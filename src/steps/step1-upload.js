const { supabase } = require('../../config/database');
const { randomUUID } = require('crypto');
const fs = require('fs').promises;
const { parse } = require('csv-parse/sync');

class Step1Upload {
  constructor(runId = null) {
    this.runId = runId || randomUUID();
  }

  async uploadCompanies(csvFilePath) {
    console.log(`🚀 Step 1: Starting company upload (Run ID: ${this.runId})`);
    
    try {
      // Read and parse CSV
      const companies = await this.parseCsvFile(csvFilePath);
      console.log(`📁 Parsed ${companies.length} companies from CSV`);
      
      // Validate and normalize
      const normalizedCompanies = await this.validateAndNormalizeCompanies(companies);
      console.log(`✅ Validated ${normalizedCompanies.length} companies`);
      
      // Upload to Supabase
      const results = await this.uploadToSupabase(normalizedCompanies);
      
      // Log success
      await this.logWorkflowEvent(null, '1', 'upload', 'success', 
        `Uploaded ${results.length} companies`, { count: results.length });
      
      console.log(`✨ Step 1 Complete: ${results.length} companies uploaded`);
      return results;
      
    } catch (error) {
      await this.logWorkflowEvent(null, '1', 'upload', 'error', error.message);
      console.error('❌ Step 1 failed:', error.message);
      throw error;
    }
  }

  async parseCsvFile(filePath) {
    const fileContent = await fs.readFile(filePath, 'utf-8');
    const records = parse(fileContent, { 
      columns: true, 
      skip_empty_lines: true,
      trim: true 
    });
    return records;
  }

  async validateAndNormalizeCompanies(companies) {
    const normalized = [];
    
    for (const company of companies) {
      try {
        // Handle both company_url and homepage_url field names
        const homepageUrl = company.company_url || company.homepage_url;
        
        if (!company.company_name?.trim()) {
          console.warn(`⚠️  Skipping company with missing name:`, company);
          continue;
        }
        
        if (!homepageUrl?.trim()) {
          console.warn(`⚠️  Skipping ${company.company_name} - missing URL`);
          continue;
        }
        
        // Normalize company name
        const companyName = company.company_name.trim();
        
        // Generate slug
        const companySlug = this.slugify(companyName);
        
        // Validate and normalize URL
        const validUrl = this.validateUrl(homepageUrl.trim());
        if (!validUrl) {
          console.warn(`⚠️  Skipping ${companyName} - invalid URL: ${homepageUrl}`);
          continue;
        }
        
        // Handle category_init field (can be comma-separated)
        let categoriesInit = null;
        if (company.category_init?.trim()) {
          categoriesInit = company.category_init.split(',').map(c => c.trim()).filter(c => c);
        }
        
        normalized.push({
          company_name: companyName,
          company_slug: companySlug,
          homepage_url: validUrl,
          categories_init: categoriesInit,
          run_id: this.runId,
          status: 'initialized'
        });
        
      } catch (error) {
        console.warn(`⚠️  Error processing ${company.company_name}:`, error.message);
      }
    }
    
    return normalized;
  }

  slugify(text) {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  validateUrl(url) {
    try {
      // Add protocol if missing
      if (!/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
      }
      
      // Parse to validate format
      const parsed = new URL(url);
      
      // Remove tracking parameters
      parsed.searchParams.delete('utm_source');
      parsed.searchParams.delete('utm_medium');
      parsed.searchParams.delete('utm_campaign');
      parsed.searchParams.delete('ref');
      
      return parsed.toString();
    } catch (error) {
      return null;
    }
  }

  async uploadToSupabase(companies) {
    const { data, error } = await supabase
      .from('companies')
      .upsert(companies, { 
        onConflict: 'homepage_url',
        ignoreDuplicates: false 
      })
      .select();
    
    if (error) {
      throw new Error(`Supabase upload failed: ${error.message}`);
    }
    
    return data;
  }

  async logWorkflowEvent(companyId, step, eventType, status, message, payload = {}) {
    try {
      await supabase
        .from('workflow_events')
        .insert({
          company_id: companyId,
          run_id: this.runId,
          step: parseInt(step),
          node_id: '1a-upload',
          event_type: eventType,
          status: status,
          message: message,
          payload: payload,
          actor: 'system'
        });
    } catch (err) {
      console.error('Failed to log event:', err);
    }
  }
}

module.exports = { Step1Upload };
