// PII-free fixture of the supported Google export structure. No copied Google
// metadata, user cells, archive bytes, names, phone numbers, or identifiers.
module.exports=function fixture(api,xlsx,snapshot,rows,googleShape){
  const wb=api.buildTemplateWorkbook(xlsx,snapshot);
  xlsx.utils.sheet_add_aoa(wb.Sheets[api.SHEET],rows,{origin:'A2'});
  const filled=xlsx.read(xlsx.write(wb,{type:'array',bookType:'xlsx'}),{type:'array',bookFiles:true});
  const xmlFile=(book,name)=>new TextDecoder().decode(book.files[name].content);
  const data=xmlFile(filled,'xl/worksheets/sheet1.xml').match(/<sheetData>[\s\S]*?<\/sheetData>/)[0];
  const archive=xlsx.CFB.read(api.buildProductTemplateBytes(xlsx,snapshot),{type:'array'});
  function add(name,text){xlsx.CFB.utils.cfb_add(archive,'Root Entry/'+name,new TextEncoder().encode(text));}
  function change(name,fn){const entry=xlsx.CFB.find(archive,'Root Entry/'+name);add(name,fn(new TextDecoder().decode(entry.content)));}
  if (!googleShape) {
    change('xl/worksheets/sheet1.xml',s=>s.replace(/<sheetData>[\s\S]*?<\/sheetData>/,data));
    return new Uint8Array(xlsx.CFB.write(archive,{type:'array',fileType:'zip',compression:false}));
  }
  const relNS='http://schemas.openxmlformats.org/package/2006/relationships';
  const officeNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const declarations=' xmlns:mx="http://schemas.microsoft.com/office/mac/excel/2008/main" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"';
  change('xl/workbook.xml',s=>s.replace('<workbook ','<workbook '+declarations+' ').replace('</workbook>',`<extLst><ext uri="GoogleSheetsCustomDataVersion2"><go:sheetsCustomData xmlns:go="http://customooxmlschemas.google.com/" r:id="rId999" roundtripDataChecksum="${'A'.repeat(43)}="/></ext></extLst></workbook>`));
  change('xl/_rels/workbook.xml.rels',s=>s.replace('</Relationships>',`<Relationship Id="rId999" Type="http://customschemas.google.com/relationships/workbookmetadata" Target="metadata"/></Relationships>`));
  add('xl/metadata','synthetic-inert-metadata-no-personal-information');
  for(let i=1;i<=2;i++){
    const part=`xl/worksheets/sheet${i}.xml`;
    change(part,s=>{
      s=s.replace('<worksheet ','<worksheet '+declarations+' ');
      if(i===1){
        s=s.replace(/<sheetData>[\s\S]*?<\/sheetData>/,data);
        s=s.replace(/<dataValidations\s+[^>]*>([\s\S]*?)<\/dataValidations>/,(_m,body)=>{
          const rules=body.match(/<dataValidation\s[^>]*>[\s\S]*?<\/dataValidation>/g);
          return '<dataValidations>'+[rules[1],rules[0],rules[3],rules[2]].join('').replaceAll(':C501',':C500').replaceAll(':D501',':D500').replaceAll(':H501',':H500').replaceAll(':J501',':J500').replaceAll(':L501',':L500').replaceAll(':I501',':I500').replaceAll(':K501',':K500').replaceAll(':M501',':M500')+'</dataValidations>';
        });
      }
      return s.replace('</worksheet>','<drawing r:id="rId900"/></worksheet>');
    });
    add(`xl/worksheets/_rels/sheet${i}.xml.rels`,`<Relationships xmlns="${relNS}"><Relationship Id="rId900" Type="${officeNS}/drawing" Target="../drawings/drawing${i}.xml"/></Relationships>`);
    add(`xl/drawings/drawing${i}.xml`,'<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>');
  }
  return new Uint8Array(xlsx.CFB.write(archive,{type:'array',fileType:'zip',compression:false}));
};
