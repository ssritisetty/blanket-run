import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { aiIntake } from '../functions/ai-intake/resource';
import { claimBundle } from '../functions/claim-bundle/resource';
import { confirmDelivery } from '../functions/confirm-delivery/resource';
import { demoTools } from '../functions/demo-tools/resource';
import { expireClaims } from '../functions/expire-claims/resource';
import { notifyMidroute } from '../functions/notify-midroute/resource';
import { routePlanner } from '../functions/route-planner/resource';
import { updateDelivery } from '../functions/update-delivery/resource';
import { voiceRequest } from '../functions/voice-request/resource';

/**
 * Blanket Run data models and custom Lambda-backed operations.
 */
const schema = a.schema({
  ItemType: a.enum(['BLANKET', 'JACKET']),
  BundleStatus: a.enum(['AVAILABLE', 'CLAIMED', 'PICKED_UP', 'DELIVERED']),
  DeliveryStatus: a.enum(['CLAIMED', 'PICKED_UP', 'DELIVERED', 'CANCELLED']),

  WorkflowResult: a.customType({
    ok: a.boolean().required(),
    code: a.string().required(),
    message: a.string().required(),
    bundleId: a.string(),
    deliveryId: a.string(),
    shelterId: a.string(),
    actorId: a.string(),
    occurredAt: a.string(),
  }),

  RouteResult: a.customType({
    distanceKm: a.float().required(),
    durationMinutes: a.float().required(),
    usedAmazonLocation: a.boolean().required(),
    coordinatesJson: a.string().required(),
  }),

  AiPhotoEstimate: a.customType({
    ok: a.boolean().required(),
    itemType: a.string().required(),
    estimatedQuantity: a.integer().required(),
    sizeSuggestion: a.string(),
    confidenceNote: a.string().required(),
    usedBedrock: a.boolean().required(),
  }),

  VoiceNeedResult: a.customType({
    ok: a.boolean().required(),
    transcript: a.string().required(),
    itemType: a.string(),
    quantityNeeded: a.integer(),
    message: a.string().required(),
    usedTranscribe: a.boolean().required(),
  }),

  CollectionPoint: a
    .model({
      name: a.string().required(),
      area: a.string().required(),
      latitude: a.float(),
      longitude: a.float(),
      bundles: a.hasMany('Bundle', 'collectionPointId'),
    })
    .authorization((allow) => [
      allow.group('coordinator'),
      allow.authenticated().to(['read']),
    ]),

  Bundle: a
    .model({
      collectionPointId: a.id().required(),
      collectionPoint: a.belongsTo('CollectionPoint', 'collectionPointId'),
      itemType: a.ref('ItemType').required(),
      size: a.string(),
      quantity: a.integer().required(),
      status: a.ref('BundleStatus').required(),
      claimedBy: a.string(),
      claimExpiresAt: a.datetime(),
      version: a.integer().required(),
    })
    .authorization((allow) => [
      allow.group('coordinator'),
      allow.authenticated().to(['read']),
    ]),

  Shelter: a
    .model({
      name: a.string().required(),
      area: a.string().required(),
      latitude: a.float(),
      longitude: a.float(),
      needs: a.hasMany('ShelterNeed', 'shelterId'),
    })
    .authorization((allow) => [
      allow.group('coordinator'),
      allow.authenticated().to(['read']),
    ]),

  ShelterNeed: a
    .model({
      shelterId: a.id().required(),
      shelter: a.belongsTo('Shelter', 'shelterId'),
      itemType: a.ref('ItemType').required(),
      quantityNeeded: a.integer().required(),
      quantityFulfilled: a.integer().required(),
    })
    .authorization((allow) => [
      allow.group('coordinator'),
      allow.authenticated().to(['read']),
    ]),

  Delivery: a
    .model({
      bundleId: a.id().required(),
      volunteerId: a.string().required(),
      volunteerLabel: a.string(),
      shelterId: a.id(),
      status: a.ref('DeliveryStatus').required(),
      pickedUpAt: a.datetime(),
      deliveredAt: a.datetime(),
      proofPhotoKey: a.string(),
    })
    .authorization((allow) => [
      allow.group('coordinator'),
      allow.authenticated().to(['read']),
    ]),

  // Core concurrency & transactional workflow mutations
  claimBundle: a
    .mutation()
    .arguments({
      bundleId: a.id().required(),
      shelterId: a.id().required(),
      claimerTag: a.string(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(claimBundle)),

  markPickedUp: a
    .mutation()
    .arguments({
      deliveryId: a.id().required(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(updateDelivery)),

  redirectDelivery: a
    .mutation()
    .arguments({
      deliveryId: a.id().required(),
      newShelterId: a.id().required(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(updateDelivery)),

  cancelClaim: a
    .mutation()
    .arguments({
      deliveryId: a.id().required(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(updateDelivery)),

  bootstrapDemo: a
    .mutation()
    .arguments({
      reset: a.boolean(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.guest(), allow.authenticated()])
    .handler(a.handler.function(demoTools)),

  simulateMidRouteDrop: a
    .mutation()
    .arguments({
      shelterId: a.id().required(),
      itemType: a.string().required(),
      newQuantityNeeded: a.integer().required(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(demoTools)),

  confirmDelivery: a
    .mutation()
    .arguments({
      deliveryId: a.id().required(),
      shelterId: a.id(),
      proofPhotoKey: a.string(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(confirmDelivery)),

  releaseExpiredClaims: a
    .mutation()
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(expireClaims)),

  // Amazon Location Service road routing
  calculateDeliveryRoute: a
    .query()
    .arguments({
      originLat: a.float().required(),
      originLng: a.float().required(),
      destinationLat: a.float().required(),
      destinationLng: a.float().required(),
      waypointsJson: a.string(),
    })
    .returns(a.ref('RouteResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(routePlanner)),

  // Amazon SNS SMS / Email alerts
  subscribeAlerts: a
    .mutation()
    .arguments({
      channel: a.string().required(),
      endpoint: a.string().required(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(notifyMidroute)),

  notifyMidRouteChange: a
    .mutation()
    .arguments({
      shelterId: a.id().required(),
      shelterName: a.string().required(),
      itemType: a.string().required(),
      newQuantityNeeded: a.integer().required(),
      affectedVolunteerCount: a.integer().required(),
    })
    .returns(a.ref('WorkflowResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(notifyMidroute)),

  // Amazon Bedrock photo intake
  analyzeBundlePhoto: a
    .mutation()
    .arguments({
      imageBase64: a.string().required(),
      mimeType: a.string().required(),
    })
    .returns(a.ref('AiPhotoEstimate'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(aiIntake)),

  // Amazon Transcribe Telugu / Hindi voice shelter requests
  transcribeShelterVoice: a
    .mutation()
    .arguments({
      s3Key: a.string(),
      languageCode: a.string().required(),
      transcriptText: a.string(),
    })
    .returns(a.ref('VoiceNeedResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(voiceRequest)),

  // Real-time WebSocket subscription for all Lambda-backed workflow & mid-route events
  onWorkflowEvent: a
    .subscription()
    .for([
      a.ref('claimBundle'),
      a.ref('markPickedUp'),
      a.ref('redirectDelivery'),
      a.ref('cancelClaim'),
      a.ref('confirmDelivery'),
      a.ref('releaseExpiredClaims'),
      a.ref('notifyMidRouteChange'),
      a.ref('simulateMidRouteDrop'),
      a.ref('bootstrapDemo'),
    ])
    .handler(a.handler.custom({ entry: './workflowSub.js' }))
    .authorization((allow) => [allow.authenticated()]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
