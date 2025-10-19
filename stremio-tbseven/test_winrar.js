const TB7 = require('./tb7-client');
const parser = require('./parser');
(async ()=>{
  const c = new TB7();
  try{
    console.log('Searching for winrar...');
    const html = await c.search('winrar', 1);
    const rows = parser.parseSearchResults(html);
    console.log('Found rows:', rows.length);
    if(!rows.length) return;
    let row = rows.find(r => /kb/i.test(r.size) || (/mb/i.test(r.size) && parseFloat(r.size) < 5));
    if(!row) row = rows[0];
    console.log('Using:', row.label, '|', row.size);
    const step1 = await c.postDownloadStep(1, row.input);
    console.log('step1 contains Wgraj linki?', step1.includes('Wgraj linki'));
    if(!step1.includes('Wgraj linki')){
      console.log('step1 inactive, snippet:\n', step1.slice(0,400));
      return;
    }
    const step2 = await c.postDownloadStep(2);
    console.log('step2 length', step2.length);
    const parsed = parser.parseDownloadDiv(step2);
    console.log('parseDownloadDiv ->', parsed);
    if(!parsed){
      console.log('No parsed href, snippet:\n', step2.slice(0,800));
      return;
    }
    const resolved = await c.resolveAccountLink(parsed.href);
    console.log('resolved ->', resolved);
  }catch(e){
    console.error('ERROR', e && e.stack);
  }
})();
