#!/usr/bin/env node
import 'source-map-support/register';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Carrega o .env da pasta do CDK antes de ler qualquer process.env.
// O CDK/Node não faz isso automaticamente; sem este passo o synth não
// enxerga AIRA_VPC_ID, AIRA_*_SUBNET_*_ID, AIRA_VPC_CIDR etc.
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { App } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { AiraPlatformStack } from '../lib/aira-platform-stack';

const app = new App();

const region = process.env.CDK_DEFAULT_REGION ?? 'us-east-1';
const account = process.env.CDK_DEFAULT_ACCOUNT;

// Em deploy local (ministack via cdklocal) desligamos o cdk-nag: ele trata
// violações como erro no synth e não agrega no emulador. CDK_LOCAL=1 ativa isso.
const isLocal = process.env.CDK_LOCAL === '1' || process.env.CDK_LOCAL === 'true';

new AiraPlatformStack(app, 'AiraPlatformStaging', {
  env: { account, region },
  environment: 'staging',
  costCenter: 'platform-staging',
  rdsInstanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MEDIUM),
  rdsMultiAz: false,
  enableCdkNag: !isLocal,
  localMode: isLocal,
});

// new AiraPlatformStack(app, 'AiraPlatformProd', {
//   env: { account, region },
//   environment: 'prod',
//   costCenter: 'platform-prod',
//   rdsInstanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.LARGE),
//   rdsMultiAz: true,
// });

app.synth();
