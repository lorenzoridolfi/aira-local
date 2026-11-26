/**
 * Escritor de ZIP mínimo (método STORE, sem compressão) — sem dependência
 * externa. Suficiente pra empacotar os arquivos (.md/.html) de uma sessão num
 * .zip baixável no lab. Gera um arquivo válido, abrível por qualquer extrator.
 */

export interface ZipEntry {
  /** Caminho dentro do zip (use "/" para subpastas). */
  name: string;
  content: string;
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

const u16 = (n: number) => new Uint8Array([n & 0xff, (n >>> 8) & 0xff]);
const u32 = (n: number) =>
  new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);

function concat(parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function buildZip(entries: ZipEntry[]): Blob {
  const enc = new TextEncoder();
  const fileParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = enc.encode(entry.content);
    const crc = crc32(data);

    // Local file header (assinatura PK\x03\x04) + nome + dados.
    const localHeader = concat([
      u32(0x04034b50),
      u16(20), // versão necessária
      u16(0), // flags
      u16(0), // método: 0 = store
      u16(0), // hora
      u16(0), // data
      u32(crc),
      u32(data.length), // tamanho comprimido (= cru no store)
      u32(data.length), // tamanho cru
      u16(nameBytes.length),
      u16(0), // extra length
    ]);
    fileParts.push(localHeader, nameBytes, data);

    // Central directory header (assinatura PK\x01\x02).
    centralParts.push(
      concat([
        u32(0x02014b50),
        u16(20), // versão criadora
        u16(20), // versão necessária
        u16(0), // flags
        u16(0), // método
        u16(0), // hora
        u16(0), // data
        u32(crc),
        u32(data.length),
        u32(data.length),
        u16(nameBytes.length),
        u16(0), // extra
        u16(0), // comentário
        u16(0), // disco inicial
        u16(0), // attrs internos
        u32(0), // attrs externos
        u32(offset), // offset do local header
      ]),
      nameBytes,
    );

    offset += localHeader.length + nameBytes.length + data.length;
  }

  const central = concat(centralParts);
  const eocd = concat([
    u32(0x06054b50), // End of central directory (PK\x05\x06)
    u16(0), // disco
    u16(0), // disco com início da central
    u16(entries.length),
    u16(entries.length),
    u32(central.length),
    u32(offset), // offset da central directory
    u16(0), // comentário
  ]);

  // Colapsa tudo num ArrayBuffer concreto — o Blob não aceita views sobre
  // ArrayBufferLike (que poderiam ser SharedArrayBuffer).
  const allParts = [...fileParts, central, eocd];
  let total = 0;
  for (const p of allParts) total += p.length;
  const buf = new ArrayBuffer(total);
  const out = new Uint8Array(buf);
  let pos = 0;
  for (const p of allParts) {
    out.set(p, pos);
    pos += p.length;
  }
  return new Blob([buf], { type: "application/zip" });
}
