import { defineBackend } from '@aws-amplify/backend';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { CfnMap, CfnRouteCalculator } from 'aws-cdk-lib/aws-location';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { aiIntake } from './functions/ai-intake/resource';
import { claimBundle } from './functions/claim-bundle/resource';
import { confirmDelivery } from './functions/confirm-delivery/resource';
import { expireClaims } from './functions/expire-claims/resource';
import { notifyMidroute } from './functions/notify-midroute/resource';
import { routePlanner } from './functions/route-planner/resource';
import { updateDelivery } from './functions/update-delivery/resource';
import { voiceRequest } from './functions/voice-request/resource';
import { storage } from './storage/resource';

const backend = defineBackend({
  auth,
  data,
  storage,
  claimBundle,
  updateDelivery,
  confirmDelivery,
  expireClaims,
  routePlanner,
  notifyMidroute,
  aiIntake,
  voiceRequest,
});

const bundleTable = backend.data.resources.tables['Bundle'];
const deliveryTable = backend.data.resources.tables['Delivery'];
const shelterNeedTable = backend.data.resources.tables['ShelterNeed'];

// DynamoDB permissions & table env vars for workflow Lambdas
backend.claimBundle.addEnvironment('BUNDLE_TABLE', bundleTable.tableName);
backend.claimBundle.addEnvironment('DELIVERY_TABLE', deliveryTable.tableName);
bundleTable.grantReadWriteData(backend.claimBundle.resources.lambda);
deliveryTable.grantReadWriteData(backend.claimBundle.resources.lambda);

backend.updateDelivery.addEnvironment('BUNDLE_TABLE', bundleTable.tableName);
backend.updateDelivery.addEnvironment('DELIVERY_TABLE', deliveryTable.tableName);
bundleTable.grantReadWriteData(backend.updateDelivery.resources.lambda);
deliveryTable.grantReadWriteData(backend.updateDelivery.resources.lambda);

backend.confirmDelivery.addEnvironment('BUNDLE_TABLE', bundleTable.tableName);
backend.confirmDelivery.addEnvironment('DELIVERY_TABLE', deliveryTable.tableName);
backend.confirmDelivery.addEnvironment('SHELTER_NEED_TABLE', shelterNeedTable.tableName);
bundleTable.grantReadWriteData(backend.confirmDelivery.resources.lambda);
deliveryTable.grantReadWriteData(backend.confirmDelivery.resources.lambda);
shelterNeedTable.grantReadWriteData(backend.confirmDelivery.resources.lambda);

backend.expireClaims.addEnvironment('BUNDLE_TABLE', bundleTable.tableName);
backend.expireClaims.addEnvironment('DELIVERY_TABLE', deliveryTable.tableName);
bundleTable.grantReadWriteData(backend.expireClaims.resources.lambda);
deliveryTable.grantReadWriteData(backend.expireClaims.resources.lambda);

// Amazon Location Service (Map + Route Calculator) inside the data stack
const suffix = backend.data.stack.node.addr.slice(0, 8);
const locationMap = new CfnMap(backend.data.stack, 'BlanketRunMap', {
  mapName: `BlanketRunMap-${suffix}`,
  configuration: { style: 'VectorEsriStreets' },
});
const routeCalculator = new CfnRouteCalculator(backend.data.stack, 'BlanketRunRouteCalculator', {
  calculatorName: `BlanketRunRouter-${suffix}`,
  dataSource: 'Esri',
});

backend.routePlanner.addEnvironment('ROUTE_CALCULATOR_NAME', routeCalculator.calculatorName);
backend.routePlanner.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['geo:CalculateRoute'],
    resources: [routeCalculator.attrArn],
  }),
);

// Amazon SNS topic for WhatsApp-style mid-route SMS/Email alerts
const alertTopic = new Topic(backend.data.stack, 'BlanketRunAlertsTopic', {
  displayName: 'Blanket Run Mid-Route Alerts',
});
backend.notifyMidroute.addEnvironment('SNS_TOPIC_ARN', alertTopic.topicArn);
backend.notifyMidroute.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['sns:Subscribe', 'sns:Publish'],
    resources: [alertTopic.topicArn],
  }),
);

// Amazon Bedrock Runtime access for AI photo intake
backend.aiIntake.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['bedrock:InvokeModel'],
    resources: ['*'],
  }),
);

// Amazon Transcribe + S3 bucket read access for Telugu/Hindi shelter voice requests
const mediaBucket = backend.storage.resources.bucket;
backend.voiceRequest.addEnvironment('MEDIA_BUCKET_NAME', mediaBucket.bucketName);
mediaBucket.grantRead(backend.voiceRequest.resources.lambda);
backend.voiceRequest.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['transcribe:StartTranscriptionJob', 'transcribe:GetTranscriptionJob'],
    resources: ['*'],
  }),
);

backend.addOutput({
  custom: {
    locationMapName: locationMap.mapName,
    routeCalculatorName: routeCalculator.calculatorName,
    snsTopicArn: alertTopic.topicArn,
  },
});
