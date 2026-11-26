// Stub deny-all do authorizer WebSocket.
// A validação JWT via Keycloak (JWKS/jose) foi removida em .specs/features/remover-keycloak.
// Enquanto a nova autenticação não é reimplementada, o authorizer nega todas as conexões.
export const handler = async (event) => {
  return generatePolicy('anonymous', 'Deny', event.methodArn);
};

function generatePolicy(principalId, effect, resource, context) {
  return {
    principalId,
    policyDocument: {
      Version: '2012-10-17',
      Statement: [{ Action: 'execute-api:Invoke', Effect: effect, Resource: resource }],
    },
    ...(context && { context }),
  };
}
