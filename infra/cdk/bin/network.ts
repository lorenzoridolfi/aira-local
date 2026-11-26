#!/usr/bin/env node
import 'source-map-support/register';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Carrega o .env da pasta do CDK (mesmo arquivo usado por bin/aira.ts).
// Esta stack só precisa de CDK_DEFAULT_ACCOUNT/REGION e, opcionalmente, AIRA_VPC_CIDR.
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { App } from 'aws-cdk-lib';
import { NetworkProvisioningStack } from '../lib/network-provisioning-stack';

const app = new App();

const region = process.env.CDK_DEFAULT_REGION ?? 'us-east-1';
const account = process.env.CDK_DEFAULT_ACCOUNT;
const vpcCidr = process.env.AIRA_VPC_CIDR ?? '172.18.32.0/24';

// Deploy local (ministack via cdklocal): pula recursos que o emulador não suporta
// (VPC Endpoints, Flow Logs) e desliga o cdk-nag. CDK_LOCAL=1 ativa.
const isLocal = process.env.CDK_LOCAL === '1' || process.env.CDK_LOCAL === 'true';

new NetworkProvisioningStack(app, 'AiraNetworkStaging', {
  env: { account, region },
  environment: 'staging',
  costCenter: 'platform-staging',
  vpcCidr,
  natGateways: 1,
  localMode: isLocal,
  enableCdkNag: !isLocal,
});

// new NetworkProvisioningStack(app, 'AiraNetworkProd', {
//   env: { account, region },
//   environment: 'prod',
//   costCenter: 'platform-prod',
//   vpcCidr,
//   natGateways: 2, // 1 NAT por AZ para alta disponibilidade
// });

app.synth();
