#!/usr/bin/env node
/**
 * RAG Pipeline E2E Evaluation Script
 *
 * Executa o pipeline completo (texto/PDF → chunking → embedding → pgvector → busca)
 * usando infraestrutura REAL (Bedrock para embeddings, PostgreSQL+pgvector para storage)
 * e avalia a qualidade dos resultados via Cosine Similarity Score.
 *
 * Pré-requisitos:
 *   1. PostgreSQL com pgvector rodando (docker compose up -d postgres)
 *   2. Credenciais AWS configuradas para Bedrock (profile ou env vars)
 *   3. Migration 001-create-vector-store.sql aplicada
 *
 * Uso:
 *   node scripts/dev/rag-e2e-eval.mjs                          # usa texto built-in
 *   node scripts/dev/rag-e2e-eval.mjs --pdf ./meu-doc.pdf      # extrai texto de um PDF real
 *   node scripts/dev/rag-e2e-eval.mjs --threshold 0.75
 *   node scripts/dev/rag-e2e-eval.mjs --provider openai
 *   node scripts/dev/rag-e2e-eval.mjs --cleanup                # remove vetores ao final
 */

import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const API_APP_ROOT = resolve(__dirname, '../../apps/api-app');

const require = createRequire(resolve(API_APP_ROOT, 'package.json'));
const { Pool } = require('pg');
const { toSql } = require('pgvector');

// ─── Load .env ──────────────────────────────────────────────────────────────

const envPath = resolve(API_APP_ROOT, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx);
    const value = trimmed.slice(eqIdx + 1);
    if (!process.env[key]) process.env[key] = value;
  }
}

// ─── Args ───────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const THRESHOLD = parseFloat(getArg('--threshold') ?? '0.45');
const PROVIDER = getArg('--provider') ?? process.env.EMBEDDING_PROVIDER ?? 'bedrock';
const PDF_PATH = getArg('--pdf');
const CLEANUP = args.includes('--cleanup');
const VERBOSE = args.includes('--verbose');

function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : null;
}

// ─── Config ─────────────────────────────────────────────────────────────────

const DATABASE_URL = process.env.DATABASE_URL ?? '';
const EMBEDDING_DIMENSIONS = parseInt(process.env.EMBEDDING_DIMENSIONS ?? '1024', 10);
const IVFFLAT_PROBES = 10;

const PASS = '\x1b[32m✓\x1b[0m';
const FAIL = '\x1b[31m✗\x1b[0m';
const INFO = '\x1b[36mℹ\x1b[0m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

// ─── Test Data ──────────────────────────────────────────────────────────────

const TEST_DOCUMENT = {
  title: 'Política de Segurança da Informação - AIRA Corp',
  summary: 'Documento que descreve a política de segurança da informação da empresa AIRA Corp, ' +
    'incluindo controles de acesso, classificação de dados, gestão de incidentes e responsabilidades dos colaboradores.',
  content: `
POLÍTICA DE SEGURANÇA DA INFORMAÇÃO
AIRA Corp - Versão 3.2 - Janeiro 2025

1. OBJETIVO
Esta política estabelece as diretrizes e responsabilidades para proteção dos ativos de informação
da AIRA Corp, garantindo confidencialidade, integridade e disponibilidade dos dados corporativos.

2. CLASSIFICAÇÃO DE DADOS
Os dados da organização são classificados em quatro níveis:
- PÚBLICO: Informações divulgáveis sem restrição.
- INTERNO: Uso exclusivo de colaboradores. Exemplo: manuais operacionais, comunicados internos.
- CONFIDENCIAL: Acesso restrito a áreas específicas. Exemplo: dados financeiros, contratos com fornecedores.
- SECRETO: Acesso extremamente limitado. Exemplo: chaves criptográficas, credenciais de sistemas críticos.

3. CONTROLE DE ACESSO
3.1 Princípio do Menor Privilégio: Todo colaborador recebe apenas os acessos mínimos necessários
para desempenhar suas funções. Revisões trimestrais de acesso são obrigatórias.
3.2 Autenticação Multifator (MFA): Obrigatória para todos os sistemas classificados como
CONFIDENCIAL ou SECRETO. Tokens físicos FIDO2 são recomendados.
3.3 Gestão de Senhas: Mínimo de 14 caracteres, com complexidade. Rotação a cada 90 dias
para contas privilegiadas. Uso de cofre de senhas corporativo é mandatório.

4. GESTÃO DE INCIDENTES
4.1 Tempo de Resposta: Incidentes de severidade CRÍTICA devem ser reportados em até 15 minutos.
Severidade ALTA em até 1 hora. Severidade MÉDIA em até 4 horas.
4.2 Equipe de Resposta (CSIRT): Composta por representantes de TI, Jurídico, Compliance e
Comunicação. O coordenador do CSIRT tem autoridade para isolar sistemas sem aprovação prévia.
4.3 Comunicação: Incidentes CRÍTICOS exigem notificação à diretoria em até 30 minutos e,
quando aplicável, comunicação à ANPD em até 72 horas (conforme LGPD Art. 48).

5. RESPONSABILIDADES DOS COLABORADORES
- Reportar imediatamente qualquer suspeita de violação de segurança.
- Não compartilhar credenciais pessoais sob nenhuma circunstância.
- Bloquear a estação de trabalho ao se ausentar (Win+L ou Ctrl+Cmd+Q).
- Utilizar apenas software homologado pela equipe de TI.
- Criptografar dispositivos móveis que contenham dados corporativos.

6. PENALIDADES
O descumprimento desta política pode resultar em advertência formal, suspensão ou
desligamento por justa causa, conforme gravidade, além de possíveis sanções legais
previstas na LGPD e no Código Penal (Art. 154-A - invasão de dispositivo informático).
`.trim(),
};

const BUILTIN_EVAL_CASES = [
  {
    id: 'Q1',
    question: 'Qual o tempo máximo para reportar um incidente de severidade crítica?',
    expectedContext: 'Incidentes de severidade CRÍTICA devem ser reportados em até 15 minutos',
    description: 'Busca por informação factual específica (tempo de resposta)',
  },
  {
    id: 'Q2',
    question: 'Quais são os níveis de classificação de dados da empresa?',
    expectedContext: 'PÚBLICO',
    description: 'Busca por lista/enumeração (classificação de dados)',
  },
  {
    id: 'Q3',
    question: 'É obrigatório usar autenticação multifator? Em quais sistemas?',
    expectedContext: 'Autenticação Multifator (MFA): Obrigatória para todos os sistemas classificados como CONFIDENCIAL ou SECRETO',
    description: 'Busca por regra condicional (MFA)',
  },
  {
    id: 'Q4',
    question: 'O que acontece se um colaborador descumprir a política de segurança?',
    expectedContext: 'desligamento por justa causa',
    description: 'Busca por consequências (penalidades)',
  },
  {
    id: 'Q5',
    question: 'Quem tem autoridade para isolar sistemas durante um incidente?',
    expectedContext: 'sistemas sem aprovação prévia',
    description: 'Busca por papel/responsabilidade (CSIRT)',
  },
];

/**
 * Quando --pdf é usado com documento externo, carrega eval cases de um JSON
 * ao lado do PDF (ex: meu-doc.eval.json) ou usa as built-in.
 * Formato do JSON: [{ "question": "...", "expectedContext": "...", "description": "..." }]
 */
function loadEvalCases(pdfPath) {
  if (!pdfPath) return BUILTIN_EVAL_CASES;

  const evalPath = pdfPath.replace(/\.pdf$/i, '.eval.json');
  if (existsSync(evalPath)) {
    const cases = JSON.parse(readFileSync(evalPath, 'utf-8'));
    return cases.map((c, i) => ({ id: `Q${i + 1}`, ...c }));
  }

  return BUILTIN_EVAL_CASES;
}

// ─── Embedding Adapter (real, direto sem NestJS) ────────────────────────────

async function createEmbeddingAdapter() {
  if (PROVIDER === 'bedrock') {
    const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');
    const { fromIni } = require('@aws-sdk/credential-provider-ini');

    const modelId = process.env.BEDROCK_EMBEDDING_MODEL_ID ?? 'cohere.embed-v4:0';
    const region = process.env.AWS_REGION ?? 'us-east-1';
    const profile = process.env.BEDROCK_AWS_PROFILE;

    const client = new BedrockRuntimeClient({
      region,
      endpoint: `https://bedrock-runtime.${region}.amazonaws.com`,
      ...(profile && { credentials: fromIni({ profile }) }),
    });

    return {
      dimensions: EMBEDDING_DIMENSIONS,
      maxBatchSize: 96,
      async embed(texts, inputType) {
        const body = JSON.stringify({ texts, input_type: inputType, truncate: 'END' });
        const command = new InvokeModelCommand({
          modelId,
          contentType: 'application/json',
          accept: 'application/json',
          body: new TextEncoder().encode(body),
        });
        const response = await client.send(command);
        const parsed = JSON.parse(new TextDecoder().decode(response.body));
        return Array.isArray(parsed.embeddings) ? parsed.embeddings : parsed.embeddings.float;
      },
      async embedSingle(text, inputType) {
        const results = await this.embed([text], inputType);
        return results[0];
      },
    };
  }

  if (PROVIDER === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    const model = process.env.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-3-small';
    if (!apiKey) throw new Error('OPENAI_API_KEY required when --provider openai');

    return {
      dimensions: EMBEDDING_DIMENSIONS,
      maxBatchSize: 2048,
      async embed(texts, _inputType) {
        const resp = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ input: texts, model, dimensions: EMBEDDING_DIMENSIONS }),
        });
        if (!resp.ok) throw new Error(`OpenAI API error: ${resp.status} ${await resp.text()}`);
        const data = await resp.json();
        return data.data.map((d) => d.embedding);
      },
      async embedSingle(text, inputType) {
        const results = await this.embed([text], inputType);
        return results[0];
      },
    };
  }

  throw new Error(`Unsupported provider: ${PROVIDER}. Use bedrock or openai.`);
}

// ─── Text Chunker (same logic as production) ────────────────────────────────

function chunkText(text, chunkSize = 1000, overlap = 200) {
  const separators = ['\n\n', '\n', '. ', ' ', ''];

  function findBestSeparator(t) {
    for (const sep of separators) {
      if (sep === '' || t.includes(sep)) return sep;
    }
    return '';
  }

  function splitRecursive(t) {
    if (t.length <= chunkSize) return [t];
    const separator = findBestSeparator(t);
    const splits = separator === '' ? [t] : t.split(separator);
    const chunks = [];
    let current = '';

    for (const split of splits) {
      const candidate = current ? current + separator + split : split;
      if (candidate.length > chunkSize && current) {
        chunks.push(current.trim());
        const overlapText = current.slice(-overlap);
        current = overlapText + separator + split;
      } else {
        current = candidate;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks.filter((c) => c.length > 0);
  }

  return splitRecursive(text);
}

// ─── PDF Extraction ─────────────────────────────────────────────────────────

async function extractTextFromPdf(pdfPath) {
  const bytes = readFileSync(pdfPath);
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  const result = await parser.getText();
  await parser.destroy();
  return result.text;
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
  console.log(`${BOLD}  RAG Pipeline E2E Evaluation${RESET}`);
  console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
  console.log(`  Provider:   ${PROVIDER}`);
  console.log(`  Dimensions: ${EMBEDDING_DIMENSIONS}`);
  console.log(`  Threshold:  ${THRESHOLD}`);
  console.log(`  Cleanup:    ${CLEANUP}`);
  console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}\n`);

  const tenantId = randomUUID();
  const workspaceId = randomUUID();
  const assetId = randomUUID();
  let pool;

  try {
    // ─── Step 1 & 2: Obtain source text ─────────────────────────────────
    let extractedText;

    if (PDF_PATH) {
      console.log(`${BOLD}STEP 1: Carregando PDF${RESET}`);
      const resolvedPdf = resolve(PDF_PATH);
      if (!existsSync(resolvedPdf)) {
        throw new Error(`PDF não encontrado: ${resolvedPdf}`);
      }
      console.log(`  ${PASS} PDF encontrado: ${resolvedPdf}`);

      console.log(`\n${BOLD}STEP 2: Extração de texto (pdf-parse)${RESET}`);
      extractedText = await extractTextFromPdf(resolvedPdf);
      console.log(`  ${PASS} Texto extraído: ${extractedText.length} caracteres`);
    } else {
      console.log(`${BOLD}STEP 1: Usando documento built-in${RESET}`);
      console.log(`  ${INFO} "${TEST_DOCUMENT.title}"`);
      console.log(`  ${INFO} Para usar PDF real: --pdf <caminho>`);

      console.log(`\n${BOLD}STEP 2: Texto fonte (built-in, sem extração)${RESET}`);
      extractedText = TEST_DOCUMENT.content;
      console.log(`  ${PASS} Texto carregado: ${extractedText.length} caracteres`);
    }

    if (VERBOSE) {
      console.log(`  ${INFO} Primeiros 200 chars: "${extractedText.slice(0, 200)}..."`);
    }

    // ─── Step 3: Chunk text ───────────────────────────────────────────────
    console.log(`\n${BOLD}STEP 3: Chunking (recursive, 1000/200)${RESET}`);

    const chunks = chunkText(extractedText).filter((c) => c.trim().length > 0);
    console.log(`  ${PASS} ${chunks.length} chunks gerados`);

    if (VERBOSE) {
      for (let i = 0; i < chunks.length; i++) {
        console.log(`  ${INFO} Chunk ${i}: ${chunks[i].length} chars — "${chunks[i].slice(0, 60)}..."`);
      }
    }

    // ─── Step 4: Generate embeddings ──────────────────────────────────────
    console.log(`\n${BOLD}STEP 4: Embedding (${PROVIDER}, ${EMBEDDING_DIMENSIONS}d)${RESET}`);

    const embedding = await createEmbeddingAdapter();
    const startEmbed = Date.now();
    const embeddings = await embedding.embed(chunks, 'search_document');
    const embedTime = Date.now() - startEmbed;

    console.log(`  ${PASS} ${embeddings.length} embeddings gerados em ${embedTime}ms`);
    console.log(`  ${INFO} Dimensão efetiva: ${embeddings[0].length}`);

    // ─── Step 5: Store in pgvector ────────────────────────────────────────
    console.log(`\n${BOLD}STEP 5: Armazenamento (pgvector)${RESET}`);

    pool = new Pool({ connectionString: DATABASE_URL });

    const migrationPath = resolve(API_APP_ROOT, 'sql/migrations/001-create-vector-store.sql');
    await pool.query(readFileSync(migrationPath, 'utf8'));

    const records = chunks.map((chunk, i) => ({
      vectorId: randomUUID(),
      tenantId,
      workspaceId,
      assetId,
      chunkOrdinal: i,
      contentHash: createHash('sha256').update(chunk).digest('hex'),
      embedding: embeddings[i],
      metadata: { chunkIndex: i, charLength: chunk.length },
    }));

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const r of records) {
        await client.query(
          `INSERT INTO vector_store (id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (tenant_id, asset_id, chunk_ordinal) DO UPDATE SET
             embedding = EXCLUDED.embedding, metadata = EXCLUDED.metadata`,
          [r.vectorId, r.tenantId, r.workspaceId, r.assetId, r.chunkOrdinal, r.contentHash, toSql(r.embedding), JSON.stringify(r.metadata)],
        );
      }
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    console.log(`  ${PASS} ${records.length} vetores armazenados (tenant: ${tenantId.slice(0, 8)}...)`);

    // ─── Step 6: Semantic Search + Evaluation ─────────────────────────────
    console.log(`\n${BOLD}STEP 6: Busca semântica + Avaliação${RESET}`);
    console.log(`  ${INFO} Threshold mínimo: ${THRESHOLD}\n`);

    const evalCases = loadEvalCases(PDF_PATH);
    const results = [];

    for (const evalCase of evalCases) {
      const queryEmbedding = await embedding.embedSingle(evalCase.question, 'search_query');

      const queryClient = await pool.connect();
      let searchResults;
      try {
        await queryClient.query('BEGIN');
        await queryClient.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
        await queryClient.query(`SET LOCAL ivfflat.probes = ${IVFFLAT_PROBES}`);

        const res = await queryClient.query(
          `SELECT id AS vector_id,
                  chunk_ordinal,
                  1 - (embedding <=> $2) AS score,
                  metadata
           FROM vector_store
           WHERE tenant_id = $1
             AND 1 - (embedding <=> $2) >= $3
           ORDER BY embedding <=> $2
           LIMIT 5`,
          [tenantId, toSql(queryEmbedding), 0.0],
        );
        await queryClient.query('COMMIT');
        searchResults = res.rows;
      } finally {
        queryClient.release();
      }

      const topScore = searchResults.length > 0 ? searchResults[0].score : 0;
      const topChunkIdx = searchResults.length > 0 ? searchResults[0].chunk_ordinal : -1;
      const topChunkText = topChunkIdx >= 0 ? chunks[topChunkIdx] : '';

      const contextMatch = topChunkText.includes(evalCase.expectedContext.slice(0, 40));
      const passed = topScore >= THRESHOLD && contextMatch;

      const status = passed ? PASS : FAIL;
      console.log(`  ${status} [${evalCase.id}] ${evalCase.description}`);
      console.log(`       Pergunta: "${evalCase.question}"`);
      console.log(`       Score:    ${topScore.toFixed(4)} ${topScore >= THRESHOLD ? '✓' : `✗ (< ${THRESHOLD})`}`);
      console.log(`       Context:  ${contextMatch ? '✓ chunk contém resposta esperada' : '✗ chunk NÃO contém resposta esperada'}`);

      if (VERBOSE && searchResults.length > 0) {
        console.log(`       Top chunk (ord=${topChunkIdx}): "${topChunkText.slice(0, 100)}..."`);
        console.log(`       All scores: [${searchResults.map((r) => r.score.toFixed(3)).join(', ')}]`);
      }
      console.log('');

      results.push({
        id: evalCase.id,
        question: evalCase.question,
        description: evalCase.description,
        topScore,
        contextMatch,
        passed,
        topK: searchResults.map((r) => ({ score: r.score, ordinal: r.chunk_ordinal })),
      });
    }

    // ─── Step 7: Summary Report ───────────────────────────────────────────
    console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);
    console.log(`${BOLD}  RESULTADO FINAL${RESET}`);
    console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);

    const passedCount = results.filter((r) => r.passed).length;
    const totalCount = results.length;
    const avgScore = results.reduce((s, r) => s + r.topScore, 0) / totalCount;
    const minScore = Math.min(...results.map((r) => r.topScore));
    const maxScore = Math.max(...results.map((r) => r.topScore));

    console.log(`  Queries:         ${totalCount}`);
    console.log(`  Passed:          ${passedCount}/${totalCount} (${((passedCount / totalCount) * 100).toFixed(0)}%)`);
    console.log(`  Avg Score:       ${avgScore.toFixed(4)}`);
    console.log(`  Min Score:       ${minScore.toFixed(4)}`);
    console.log(`  Max Score:       ${maxScore.toFixed(4)}`);
    console.log(`  Threshold:       ${THRESHOLD}`);
    console.log(`  Provider:        ${PROVIDER}`);
    console.log(`  Embed time:      ${embedTime}ms`);
    console.log(`  Chunks:          ${chunks.length}`);
    console.log(`${BOLD}═══════════════════════════════════════════════════════════════${RESET}`);

    if (passedCount === totalCount) {
      console.log(`\n  ${PASS} ${BOLD}Pipeline RAG funcionando corretamente!${RESET}\n`);
    } else {
      console.log(`\n  ${FAIL} ${BOLD}${totalCount - passedCount} query(ies) abaixo do threshold — investigar.${RESET}\n`);
    }

    // ─── Cleanup ──────────────────────────────────────────────────────────
    if (CLEANUP) {
      console.log(`${INFO} Cleanup: removendo vetores de avaliação...`);
      await pool.query('DELETE FROM vector_store WHERE tenant_id = $1', [tenantId]);
      console.log(`${PASS} Vetores removidos.\n`);
    } else {
      console.log(`${INFO} Vetores mantidos no banco (tenant: ${tenantId})`);
      console.log(`${INFO} Para remover: node scripts/dev/rag-e2e-eval.mjs --cleanup\n`);
    }

    process.exit(passedCount === totalCount ? 0 : 1);
  } catch (err) {
    console.error(`\n${FAIL} Erro fatal:`, err.message);
    if (VERBOSE) console.error(err.stack);

    if (CLEANUP && pool) {
      try { await pool.query('DELETE FROM vector_store WHERE tenant_id = $1', [tenantId]); } catch {}
    }

    process.exit(2);
  } finally {
    if (pool) await pool.end();
  }
}

main();
