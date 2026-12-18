# Blanket Run — Hackathon Submission Writeup

## The Problem
Every winter, volunteer groups collect thousands of donated blankets and jackets across neighborhood drop-off points while night shelters face fluctuating, urgent demand. Coordinating deliveries over group chats breaks down fast: two volunteers head out to claim the same pile of blankets, shelters receive items they no longer need while colder shelters go short, and coordinators lose track of what is still available versus already in transit.

## What We Built
**Blanket Run** is a real-time winter relief logistics app built with **AWS Amplify Gen 2, React, TypeScript, AppSync, Lambda, Cognito, DynamoDB, S3, SNS, Amazon Location Service, Amazon Bedrock, and Amazon Transcribe**:

- **Role-based workflows & multilingual UI:** Coordinators manage intake and live shelter needs; volunteers view open stock, suggested matches, and a full **English / Telugu (`తెలుగు`) / Hindi (`हिन्दी`)** interface.
- **Collision-proof claiming:** Claiming a bundle executes an AWS Lambda function that performs a **DynamoDB Conditional Write** (`ConditionExpression: attribute_exists(id) AND #status = :available`). If two volunteers tap Claim at the exact same instant, DynamoDB guarantees atomically that one succeeds and the other receives *"Already claimed by another volunteer"*.
- **Cold-night priority & multi-stop routing:** Pulls tonight's minimum temperature forecast to prioritize the coldest shelters, renders a live city map powered by **Amazon Location Service** (`CalculateRouteCommand`), and orders multiple claimed pickups/drop-offs for the shortest trip.
- **Real-time sync, 30m claim expiry & WhatsApp-style SNS alerts:** AppSync WebSocket subscriptions update every browser instantly; an EventBridge-scheduled Lambda returns unclaimed 30-minute locks to `AVAILABLE`. When a shelter lowers its need mid-route, volunteers receive an in-app redirect alert plus an **Amazon SNS** SMS/Email notification.
- **QR Pickup, S3 Proof of Delivery & AI Intake:** Printable bundle QR codes (`jsQR` scanner) confirm pickup; S3 delivery proof photos appear on the live Dashboard alongside the Volunteer Leaderboard; coordinators can photograph donation piles (**Amazon Bedrock**) or record Telugu/Hindi shelter voice requests (**Amazon Transcribe**) to pre-fill forms.

## Where AWS Fits
- **AWS Amplify Gen 2 & Amplify Hosting:** Full-stack TypeScript infrastructure-as-code and managed frontend hosting.
- **Amazon Cognito:** Authentication and role authorization (`coordinator` and `volunteer` groups).
- **AWS AppSync:** Managed GraphQL API and WebSocket subscriptions for zero-refresh live state.
- **Amazon DynamoDB:** Conditional writes (`claimBundle`) and ACID transactions (`confirmDelivery`, `markPickedUp`).
- **AWS Lambda + EventBridge + CloudWatch:** Serverless business logic, 5-minute claim expiry sweeps, and structured logs.
- **Amazon Location Service, SNS, S3, Bedrock & Transcribe:** Road routing, SMS/Email alerts, media storage, vision pile counting, and Telugu/Hindi voice-to-need intake.
