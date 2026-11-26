// Mock para @aws-sdk/s3-request-presigner — não utilizado em testes de email templates
export const getSignedUrl = () => Promise.resolve('https://mock-presigned-url.example.com');
