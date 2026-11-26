import { DynamoDBClient, DeleteItemCommand } from '@aws-sdk/client-dynamodb';

const ddb = new DynamoDBClient({});
const table = process.env.WEBSOCKET_CONNECTIONS_TABLE;

export const handler = async (event) => {
  const connectionId = event.requestContext?.connectionId;
  if (!table || !connectionId) {
    return { statusCode: 200 };
  }

  await ddb.send(
    new DeleteItemCommand({
      TableName: table,
      Key: { connection_id: { S: connectionId } },
    }),
  );

  return { statusCode: 200 };
};
