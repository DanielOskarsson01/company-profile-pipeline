require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

async function testConnection() {
  console.log('🔍 Testing Supabase connection...');
  
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_KEY
    );

    const { data, error } = await supabase
      .from('companies')
      .select('*')
      .limit(1);
    
    if (error) throw error;
    
    console.log('✅ Database connection successful!');
    console.log('✅ Companies table accessible');
    
  } catch (error) {
    console.error('❌ Connection failed:', error.message);
  }
}

testConnection();
