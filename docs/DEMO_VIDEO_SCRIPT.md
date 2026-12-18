# Blanket Run — 3-Minute Demo Video Script

**Total target length:** 3:00 (180 seconds)
**Prep before recording:**
- Have `npx ampx sandbox` (or your live Amplify Hosting URL) open and `npm run seed` already run.
- Open **3 browser windows**: Coordinator, Volunteer 1 (left), Volunteer 2 (right).
- Have **AWS Console** open in a tab (DynamoDB `Bundle` table + CloudWatch Logs for `claim-bundle`).

---

## [0:00 – 0:20] The Problem (20 seconds)
> **On screen:** Show the Blanket Run Dashboard & Live Map briefly.
>
> **Script:**
> "Every winter, volunteer groups collect donated blankets and jackets across the city, while night shelters report changing needs. Coordinating over chat leads to two big failures: two volunteers race to pick up the exact same bundle, or a shelter's need drops while a volunteer is already mid-route. **Blanket Run** solves both with AWS Amplify Gen 2, AppSync, Lambda, DynamoDB, Location Service, SNS, S3, Bedrock, and Transcribe."

---

## [0:20 – 2:20] Live App Demo (2 minutes)

### Part A — AI Intake, Voice Requests, Map & Cold-Night Matching (0:20 – 0:50)
> **On screen:** Quickly show Coordinator uploading a donation photo (Bedrock pre-fills the bundle) and switching to Volunteer view (live map + tonight's temperature badges + Telugu/Hindi switcher).
>
> **Script:**
> "Coordinators can log stock—even using Amazon Bedrock to estimate counts from a photo, or Amazon Transcribe for Telugu and Hindi shelter voice requests. On the Volunteer view, volunteers can switch to Telugu or Hindi, see every collection point and shelter on our live map, and get suggested matches prioritized by tonight's forecast temperature and shortest distance."

### Part B — Double-Claim Collision Proof (0:50 – 1:25)
> **On screen:** Both Volunteer 1 and Volunteer 2 tap **Claim Bundle** on the same `25 x blanket` bundle at the same time.
>
> **Script:**
> "Now let's test the hard part: both volunteers tap **Claim Bundle** simultaneously. Our `claimBundle` Lambda executes a DynamoDB conditional write requiring `status = AVAILABLE`. Volunteer 1 gets the 30-minute lock and multi-stop route, while Volunteer 2 gets `'Already claimed by another volunteer'`—and AppSync subscriptions update all screens without refreshing. Our `npm run test:double-claim` script verifies this programmatically too."

### Part C — QR Pickup, Mid-Route Change + SNS Alert & S3 Proof (1:25 – 2:05)
> **On screen:** Volunteer 1 clicks **Scan QR to Pick Up**, verifies the bundle QR code, then Coordinator lowers Begumpet Night Shelter's need. Volunteer 1 gets the Mid-Route Alert + clicks **Redirect**, attaches an S3 proof photo, and clicks **Confirm Delivery**.
>
> **Script:**
> "Volunteer 1 confirms pickup by scanning the bundle's QR code. Mid-route, the coordinator reduces Begumpet Shelter's need—triggering an Amazon SNS alert and an instant in-app redirect suggestion to the next best shelter. Volunteer 1 redirects, uploads a proof-of-delivery photo to Amazon S3, and confirms delivery inside a DynamoDB transaction so `quantityFulfilled` never exceeds `quantityNeeded`."

### Part D — Live Dashboard & Leaderboard (2:05 – 2:20)
> **On screen:** Click the **Dashboard** tab showing KPIs, S3 proof thumbnail, and Volunteer Leaderboard.
>
> **Script:**
> "On the live Dashboard, coordinators track collected, claimed, delivered, and unmet items, view S3 proof photos, and see the Volunteer Leaderboard."

---

## [2:20 – 2:50] AWS Console Proof (30 seconds)
> **On screen:** Show AWS Console → DynamoDB `Bundle` & `ShelterNeed` tables, then CloudWatch Logs (`/aws/lambda/...claim-bundle...`).
>
> **Script:**
> "All of this runs on real AWS services: DynamoDB stores the conditional `version` and transactional fulfillment counts, CloudWatch logs every `claim-bundle` and `confirm-delivery` execution, and EventBridge runs `expire-claims` every 5 minutes to release unclaimed bundles."

---

## [2:50 – 3:00] Closing (10 seconds)
> **On screen:** Back to the live Blanket Run app / GitHub repo.
>
> **Script:**
> "Blanket Run turns winter donations into reliable, collision-free deliveries. Thanks for watching!"
