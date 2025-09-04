const { supabase } = require('../../config/database');
const { randomUUID } = require('crypto');

class Step2Discovery {
  constructor(runId = null) {
    this.runId = runId || randomUUID();
  }

  async discoverUrls(companyId = null) {
    console.log(`🔍 Step 2: Starting enhanced URL discovery`);
    
    try {
      const companies = await this.getCompaniesForProcessing(companyId);
      console.log(`📋 Processing ${companies.length} companies for URL discovery`);
      
      let totalUrlsFound = 0;
      
      for (const company of companies) {
        console.log(`🏢 Discovering URLs for: ${company.company_name}`);
        
        const urls = await this.discoverCompanyUrls(company);
        
        if (urls.length > 0) {
          await this.saveDiscoveredUrls(company.company_id, urls);
          totalUrlsFound += urls.length;
          
          await this.logWorkflowEvent(company.company_id, '2', 'discovery', 'success',
            `Found ${urls.length} URLs`, { urls_found: urls.length });
          
          console.log(`   ✅ Found ${urls.length} URLs`);
        } else {
          console.log(`   ⚠️  No URLs found`);
        }
        
        // Small delay between companies to be respectful
        await this.sleep(500);
      }
      
      console.log(`✨ Step 2 Complete: ${totalUrlsFound} total URLs discovered`);
      return { companies_processed: companies.length, total_urls: totalUrlsFound };
      
    } catch (error) {
      console.error('❌ Step 2 failed:', error.message);
      throw error;
    }
  }

  async getCompaniesForProcessing(companyId) {
    let query = supabase
      .from('companies')
      .select('company_id, company_name, company_slug, homepage_url')
      .eq('status', 'initialized');
    
    if (companyId) {
      query = query.eq('company_id', companyId);
    }
    
    const { data, error } = await query;
    
    if (error) {
      throw new Error(`Failed to fetch companies: ${error.message}`);
    }
    
    return data;
  }

  async discoverCompanyUrls(company) {
    const discovered = new Set();
    
    // Generate enhanced seed URLs
    const seedUrls = this.generateEnhancedSeeds(company.homepage_url);
    console.log(`   🌱 Generated ${seedUrls.length} seed URLs`);
    
    // Validate URLs with HEAD checks
    const validUrls = await this.validateUrlsWithHeadCheck(seedUrls);
    console.log(`   ✅ ${validUrls.length} URLs are accessible`);
    
    validUrls.forEach(url => discovered.add(url));
    
    // Prioritize and cap URLs
    const finalUrls = this.prioritizeUrls([...discovered], 30);
    console.log(`   🎯 Selected top ${finalUrls.length} URLs`);
    
    return finalUrls;
  }

  generateEnhancedSeeds(homepageUrl) {
    const PATHS = [
      // Core pages
      'about', 'company', 'products', 'solutions', 'platform', 
      'press', 'news', 'blog', 'partners', 'careers', 'contact', 
      'investors', 'resources', 'case-studies',
      
      // Content hubs
      'insights', 'knowledge-center', 'knowledge-hub', 'resource-center',
      'library', 'learn', 'academy', 'hub', 'center',
      
      // iGaming specific
      'games', 'portfolio', 'titles', 'studios', 'technology',
      'compliance', 'licensing', 'certifications', 'responsible-gaming',
      
      // Technical/Business
      'developers', 'api', 'docs', 'documentation', 'integration',
      'clients', 'customers', 'testimonials', 'success-stories', 'awards'
    ];
    
    const urls = [];
    
    try {
      const baseUrl = new URL(homepageUrl);
      
      for (const path of PATHS) {
        try {
          const url = new URL(`/${path}`, baseUrl).href;
          urls.push(url);
        } catch (error) {
          // Skip invalid URLs
        }
      }
    } catch (error) {
      console.error(`   ⚠️  Invalid homepage URL: ${homepageUrl}`);
    }
    
    return urls;
  }

  async validateUrlsWithHeadCheck(urls) {
    const validUrls = [];
    
    // Process in small batches to be respectful
    const batchSize = 3;
    for (let i = 0; i < urls.length; i += batchSize) {
      const batch = urls.slice(i, i + batchSize);
      
      const batchResults = await Promise.allSettled(
        batch.map(url => this.headCheck(url))
      );
      
      batchResults.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value) {
          validUrls.push(batch[index]);
        }
      });
      
      // Small delay between batches
      await this.sleep(200);
    }
    
    return validUrls;
  }

  async headCheck(url) {
    try {
      const response = await fetch(url, { 
        method: 'HEAD',
        signal: AbortSignal.timeout(5000),
        headers: {
          'User-Agent': 'CompanyProfileBot/1.0'
        }
      });
      return response.ok;
    } catch (error) {
      return false;
    }
  }

  prioritizeUrls(urls, maxCount) {
    const priorities = {
      about: 1, company: 1, products: 2, solutions: 2,
      games: 2, portfolio: 2, press: 3, news: 3,
      compliance: 3, licensing: 3, blog: 4
    };
    
    return urls
      .map(url => ({
        url,
        priority: this.getUrlPriority(url, priorities)
      }))
      .sort((a, b) => a.priority - b.priority)
      .slice(0, maxCount)
      .map(item => item.url);
  }

  getUrlPriority(url, priorities) {
    try {
      const path = new URL(url).pathname.toLowerCase();
      
      for (const [keyword, priority] of Object.entries(priorities)) {
        if (path.includes(keyword)) {
          return priority;
        }
      }
    } catch (error) {
      // Invalid URL gets low priority
    }
    
    return 10; // Default priority
  }

  async saveDiscoveredUrls(companyId, urls) {
    const records = urls.map(url => ({
      company_id: companyId,
      url: url,
      source_type: 'site',
      found_via: 'seed',
      run_id: this.runId,
      status_code: 200,
      is_valid: true,
      priority_score: this.getUrlPriority(url, {
        about: 1, company: 1, products: 2, solutions: 2,
        games: 2, portfolio: 2, press: 3, news: 3,
        compliance: 3, licensing: 3, blog: 4
      })
    }));

    const { error } = await supabase
      .from('discovery_links')
      .upsert(records, { onConflict: 'company_id,url' });

    if (error) {
      throw new Error(`Failed to save URLs: ${error.message}`);
    }
  }

  async logWorkflowEvent(companyId, step, eventType, status, message, payload = {}) {
    try {
      await supabase
        .from('workflow_events')
        .insert({
          company_id: companyId,
          run_id: this.runId,
          step: parseInt(step),
          node_id: '2a-discovery',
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

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = { Step2Discovery };
