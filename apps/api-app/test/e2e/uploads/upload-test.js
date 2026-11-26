const fs = require('node:fs');
const path = require('node:path');

const BASE_URL = 'http://localhost:3001/uploads';
const TENANT_ID = '00000000-0000-4000-a000-000000000001';
const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB

const FILE_PATH = path.resolve(__dirname, 'test-file.pdf');

async function request(url, options) {
  const res = await fetch(url, options);
  const body = await res.text();

  if (!res.ok) {
    throw new Error(`[${res.status}] ${options.method} ${url} → ${body}`);
  }

  return body ? JSON.parse(body) : {};
}

function readChunk(fd, offset, length) {
  const buffer = Buffer.alloc(length);
  fs.readSync(fd, buffer, 0, length, offset);
  return buffer;
}

async function run() {
  const stat = fs.statSync(FILE_PATH);
  const fileSize = stat.size;
  const fileName = path.basename(FILE_PATH);
  const mimeType = 'application/pdf';
  const totalParts = Math.ceil(fileSize / CHUNK_SIZE);

  console.log(`Arquivo: ${fileName} (${(fileSize / 1024).toFixed(1)} KB)`);
  console.log(`Partes: ${totalParts} × ${CHUNK_SIZE / 1024 / 1024} MB`);
  console.log('---');

  // 1. Initiate
  console.log('→ POST /uploads (initiate)');
  const initiate = await request(BASE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT_ID },
    body: JSON.stringify({ fileName, mimeType, fileSize }),
  });
  console.log(`  uploadId: ${initiate.uploadId}`);
  console.log(`  totalParts (server): ${initiate.totalParts}`);
  console.log('---');

  // 2. Upload parts
  const fd = fs.openSync(FILE_PATH, 'r');
  const parts = [];

  try {
    for (let i = 1; i <= totalParts; i++) {
      const offset = (i - 1) * CHUNK_SIZE;
      const length = Math.min(CHUNK_SIZE, fileSize - offset);
      const chunk = readChunk(fd, offset, length);

      console.log(`→ PUT /uploads/${initiate.uploadId}/parts/${i} (${(length / 1024).toFixed(1)} KB)`);
      const partRes = await request(
        `${BASE_URL}/${initiate.uploadId}/parts/${i}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream', 'x-tenant-id': TENANT_ID },
          body: chunk,
        }
      );
      console.log(`  etag: ${partRes.etag}`);
      parts.push({ partNumber: partRes.partNumber, etag: partRes.etag });
    }
  } catch (err) {
    console.error('Erro no upload de parte. Abortando...');
    await request(`${BASE_URL}/${initiate.uploadId}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': TENANT_ID },
    });
    throw err;
  } finally {
    fs.closeSync(fd);
  }

  console.log('---');

  // 3. Complete
  console.log(`→ POST /uploads/${initiate.uploadId}/complete`);
  const complete = await request(`${BASE_URL}/${initiate.uploadId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT_ID },
    body: JSON.stringify({ parts }),
  });
  console.log('  Resposta:', JSON.stringify(complete, null, 2));
  console.log('---');

  // 4. Status
  console.log(`→ GET /uploads/${initiate.uploadId}`);
  const status = await request(`${BASE_URL}/${initiate.uploadId}`, {
    method: 'GET',
    headers: { 'x-tenant-id': TENANT_ID },
  });
  console.log('  Status:', JSON.stringify(status, null, 2));
  console.log('---');

  const fileUrl = `http://localhost:4566/${complete.bucket}/${complete.key}`;
  console.log('✓ Upload completo com sucesso!');
  console.log(`\n📎 Visualizar no navegador:\n   ${fileUrl}`);
}

run().catch((err) => {
  console.error('✗ Falha:', err.message);
  process.exit(1);
});
