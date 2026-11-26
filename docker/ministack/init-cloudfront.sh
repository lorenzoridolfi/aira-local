#!/bin/bash
set -euo pipefail

# Cria distribution e OAC no ministack para paridade de API.
# Distribuições no ministack são metadata-only — download real usa S3 pre-signed URLs.

awslocal cloudfront create-distribution \
  --origin-domain-name aira-documents-local.s3.localhost.localstack.cloud:4566 \
  --default-root-object index.html

awslocal cloudfront create-origin-access-control \
  --origin-access-control-config \
    Name=aira-docs-oac,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3

echo "CloudFront distribution + OAC created (metadata-only)"
