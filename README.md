# Blanket Run

**Blanket Run** turns piles of donated winter blankets and jackets into coordinated, collision-free shelter deliveries. Built for the **AWS x WeMakeDevs Winter Hacks** hackathon.

## The Problem
During winter relief drives, community groups collect donated blankets and jackets at multiple drop-off points while night shelters send changing requests across the city. Without real-time coordination:
- Two volunteers drive to the same pickup point for the same bundle (**double-claim race**).
- Volunteers leave without knowing which nearby shelter is coldest tonight or needs that item most.
- A shelter lowers or fulfills its need while a volunteer is already mid-route, risking wasted trips or over-counted deliveries.

## Key Features
- **Cognito Role-Based Login:** Email sign-in with `coordinator` and `volunteer` groups.
- **Collision-Proof Claiming:** `claimBundle` AWS Lambda executes a **DynamoDB Conditional Write** (`ConditionExpression: attribute_exists(id) AND #status = :available`), guaranteeing exactly one winner under simultaneous taps.
- **Cold-Night Priority & Suggested Matches:** Fetches tonight's forecast temperature (`Open-Meteo`) and ranks shelters by cold urgency, item match, surplus avoidance, and Haversine distance.
- **Live Map & Multi-Stop Route Optimization:** Interactive map (`Leaflet`) backed by **Amazon Location Service** (`CalculateRouteCommand`) and a nearest-neighbor multi-stop route planner.
- **Live AppSync Subscriptions & 30m Claim Expiry:** Every screen updates automatically over WebSockets; an EventBridge-scheduled Lambda (`every 5m`) returns expired 30-minute claims to `AVAILABLE`.
- **Mid-Route Change + Amazon SNS Alerts:** Lowering a shelter need broadcasts a live in-app alert + **Amazon SNS** SMS/Email notification and suggests the next best shelter; delivery confirmation uses a **DynamoDB Transaction (`TransactWriteCommand`)** so `quantityFulfilled <= quantityNeeded`.
- **AI Photo Intake (Amazon Bedrock):** Coordinators upload a donation pile photo and Bedrock (`ConverseCommand`) pre-fills item type and count.
- **Multilingual Voice Requests (Amazon Transcribe):** Shelter staff record requests in **Telugu (`te-IN`)**, **Hindi (`hi-IN`)**, or **English (`en-IN`)**, transcribed from S3 into structured shelter needs.
- **QR Code Pickup & S3 Proof of Delivery:** Each bundle gets a printable QR code (`jsQR` scanner verifies pickup), and volunteers upload delivery proof photos to **Amazon S3** displayed on the Dashboard.
- **Telugu & Hindi Volunteer UI + Leaderboard:** Instant language switcher (`English / తెలుగు / हिन्दी`) and live volunteer leaderboard.

## Architecture

```mermaid
flowchart LR
  U1["Coordinator Browser"] -->|Cognito JWT| AS["AWS AppSync GraphQL + WebSockets"]
  U2["Volunteer Browsers (EN / TE / HI)"] -->|Cognito JWT| AS
  AS -->|CRUD + Subscriptions| DDB[("Amazon DynamoDB Tables")]
  AS -->|claimBundle / markPickedUp / confirmDelivery| L1["Workflow Lambdas (Conditional & TransactWrite)"]
  L1 --> DDB
  AS -->|calculateDeliveryRoute| LOC["Amazon Location Service"]
  AS -->|analyzeBundlePhoto| BR["Amazon Bedrock"]
  AS -->|transcribeShelterVoice| TR["Amazon Transcribe"]
  AS -->|subscribeAlerts / notifyMidRouteChange| SNS["Amazon SNS (SMS / Email)"]
  U2 -->|Proof & Voice Media| S3[("Amazon S3 (Amplify Storage)")]
  TR --> S3
  EB["EventBridge (every 5m)"] --> L2["expire-claims Lambda"]
  L2 --> DDB
  H["AWS Amplify Hosting"] -->|Serves React + Vite App| U2
```

## Setup & Running Locally
1. **Prerequisites:** Node.js 20+, an AWS account, and AWS CLI configured (`aws configure`).
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Start the Amplify cloud sandbox (Terminal 1 — keep running):**
   ```bash
   npx ampx sandbox
   ```
4. **Seed Hyderabad demo data + test users:**
   ```bash
   npm run seed
   ```
5. **Run the frontend (Terminal 2):**
   ```bash
   npm run dev
   ```
6. **Run the automated double-claim concurrency test:**
   ```bash
   npm run test:double-claim
   ```

## Credits & AI Tools Used
- **Open-source libraries & templates:** Vite `react-ts` (MIT), AWS Amplify Gen 2 & AWS SDK v3 (Apache-2.0), Leaflet (BSD-2-Clause), `qrcode` (MIT), `jsqr` (Apache-2.0), Open-Meteo weather API (CC BY 4.0).
- **AI coding tools used:** Claude and Antigravity (Google DeepMind) for architecture, Lambda handlers, React components, and documentation.
