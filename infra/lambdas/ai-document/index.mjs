// Lambda: ai-document
// Trigger: s3:ObjectCreated:* no bucket aira-assets-{env} sob prefixo tenant/*/assets/*.
// Responsabilidade: iniciar execução de VectorizeAsset com a chave do objeto.
// Stub: log estruturado + retorno OK. Implementação real entra com US de upload.

import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});
const stateMachineArn = process.env.VECTORIZE_ASSET_STATE_MACHINE_ARN;

export const handler = async (event) => {
  for (const record of event.Records ?? []) {
    const bucket = record.s3?.bucket?.name;
    const key = decodeURIComponent((record.s3?.object?.key ?? '').replace(/\+/g, ' '));

    console.log(JSON.stringify({ level: 'info', service: 'ai-document', bucket, key }));

    if (!stateMachineArn) {
      console.log(JSON.stringify({ level: 'warn', msg: 'VECTORIZE_ASSET_STATE_MACHINE_ARN not set; skipping' }));
      continue;
    }

    await sfn.send(
      new StartExecutionCommand({
        stateMachineArn,
        input: JSON.stringify({ bucket, key }),
      }),
    );
  }
  return { ok: true };
};
