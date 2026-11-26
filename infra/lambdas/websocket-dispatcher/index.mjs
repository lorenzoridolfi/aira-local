import { ApiGatewayManagementApiClient, PostToConnectionCommand, GoneException } from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient, QueryCommand, DeleteItemCommand } from '@aws-sdk/client-dynamodb';

const ddb = new DynamoDBClient({});
const table = process.env.WEBSOCKET_CONNECTIONS_TABLE;
const apiEndpoint = process.env.WEBSOCKET_API_ENDPOINT;

export const handler = async (event) => {
  if (!table || !apiEndpoint) {
    console.log(JSON.stringify({ level: 'warn', service: 'websocket-dispatcher', msg: 'missing config', table: !!table, apiEndpoint: !!apiEndpoint }));
    return { ok: false };
  }

  const apigw = new ApiGatewayManagementApiClient({ endpoint: apiEndpoint });

  for (const record of event.Records ?? []) {
    const payload = JSON.parse(record.body);
    const { tenantId, userId, channel, event: eventName, data } = payload;

    const connections = await findConnections(tenantId, userId, data?.workspaceId);
    const message = Buffer.from(JSON.stringify({ channel, event: eventName, data }));

    await Promise.all(
      connections.map((connId) =>
        apigw
          .send(new PostToConnectionCommand({ ConnectionId: connId, Data: message }))
          .catch(async (err) => {
            if (err instanceof GoneException || err.statusCode === 410) {
              await removeStaleConnection(connId);
              return;
            }
            console.log(JSON.stringify({ level: 'warn', service: 'websocket-dispatcher', connId, err: String(err) }));
          }),
      ),
    );
  }

  return { ok: true };
};

async function findConnections(tenantId, userId, workspaceId) {
  const params = {
    TableName: table,
    IndexName: 'tenant-user-index',
    KeyConditionExpression: 'tenant_id = :tid',
    ExpressionAttributeValues: {
      ':tid': { S: tenantId },
    },
  };

  if (userId) {
    params.KeyConditionExpression += ' AND user_id = :uid';
    params.ExpressionAttributeValues[':uid'] = { S: userId };
  }

  const result = await ddb.send(new QueryCommand(params));
  let items = result.Items ?? [];

  if (workspaceId) {
    items = items.filter((item) => item.workspace_id?.S === workspaceId);
  }

  return items.map((item) => item.connection_id.S);
}

async function removeStaleConnection(connectionId) {
  await ddb.send(
    new DeleteItemCommand({
      TableName: table,
      Key: { connection_id: { S: connectionId } },
    }),
  ).catch(() => {});
}
