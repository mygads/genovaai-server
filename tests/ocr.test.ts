import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
import {extract} from '../src/modules/v3/documents';
import {prisma} from '../src/lib/prisma';
import {after} from 'node:test';
after(()=>prisma.$disconnect());
function scannedPdf(){
 const canvas=createCanvas(1200,800),c=canvas.getContext('2d');
 c.fillStyle='white';c.fillRect(0,0,1200,800);c.fillStyle='black';c.font='bold 54px Arial';c.fillText('DATA WAREHOUSE',90,160);c.font='42px Arial';c.fillText('Fact table stores measurements.',90,280);c.fillText('Tabel fakta menyimpan ukuran.',90,380);
 const image=canvas.toBuffer('image/jpeg'),stream='q 600 0 0 400 0 0 cm /Im0 Do Q';
 const objects=[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'),Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width 1200 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.length+' >>\nstream\n'),image,Buffer.from('\nendstream')]),Buffer.from('<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream')];
 let out=Buffer.from('%PDF-1.4\n'),offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(out.length);out=Buffer.concat([out,Buffer.from((i+1)+' 0 obj\n'),objects[i],Buffer.from('\nendobj\n')]);}
 const xref=out.length;return Buffer.concat([out,Buffer.from('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF')]);
}
test('image-only PDF uses local Indonesian/English OCR and preserves page provenance',async()=>{const sections=await extract('scan.pdf',scannedPdf());assert.match(sections[0].locator,/Page 1 \(OCR\)/);assert.match(sections[0].text,/DATA WAREHOUSE/i);assert.match(sections[0].text,/fact table stores measurements/i);assert.match(sections[0].text,/tabel fakta menyimpan ukuran/i);console.log('Local OCR recognized both synthetic English and Indonesian lines.');});
