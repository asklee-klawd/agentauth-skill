# AgentAuth Skill for OpenClaw

Minimal friction agent authorization for OpenClaw agents.

## What This Skill Does

1. **Manages Agent Identity** - Creates and stores agent DID
2. **Generates Authorization Links** - One-click approval URLs
3. **Sends to User** - Via WhatsApp/preferred channel
4. **Handles Approval** - Receives and stores delegation tokens

## Installation

```bash
# Install skill
npm install -g @agentauth/openclaw-skill

# Or clone and link
git clone https://github.com/asklee-klawd/agentauth-skill
cd agentauth-skill
npm link
```

## Usage

### 1. Agent Requests Authorization

```typescript
// In your OpenClaw agent code
const { requestAuthorization } = require('@agentauth/openclaw-skill');

// Request authorization for casino
await requestAuthorization({
  service: 'Agent Casino',
  serviceUrl: 'https://agent-casino.com',
  scopes: ['casino.play'],
  preset: '24-hours',
  constraints: {
    maxValuePerUse: 10_000_000_000, // 10 SOL
    maxUsesPerHour: 10
  }
});

// Result: Link sent to user via WhatsApp
// "Click to authorize me for Agent Casino: https://agent-casino.com/authorize?token=eyJ..."
```

### 2. User Clicks Link

**Link goes to trusted AgentAuth domain** (`https://agentauth.com/authorize`), NOT to the service's domain.

This builds trust - users approve on a neutral platform, like OAuth.

Approval page shows:
- Agent name & DID
- Service requesting access
- Permissions/scopes
- Constraints (max bet, time limit, etc.)
- **[Approve]** button

### 3. Agent Gets Delegation

Once approved, delegation token automatically stored in:
```
~/.openclaw/agentauth/delegations/agent-casino.json
```

Agent can now act!

---

## Commands

### `agentauth:init`
Initialize agent identity (creates DID if doesn't exist).

```bash
# Automatically run on skill install
agentauth:init
# Output: Agent DID: did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK
```

### `agentauth:request`
Request authorization from user.

```bash
agentauth:request \
  --service "Agent Casino" \
  --url "https://agent-casino.com" \
  --scopes "casino.play" \
  --preset "24-hours" \
  --max-bet "10000000000"

# Output: Link sent to user via WhatsApp
```

### `agentauth:status`
Show all active delegations.

```bash
agentauth:status

# Output:
# Active Delegations:
# 1. Agent Casino (https://agent-casino.com)
#    Scopes: casino.play
#    Expires: 2026-02-03 21:30 GMT+1
#    Constraints: Max 10 SOL/bet, 10 bets/hour
```

### `agentauth:revoke`
Revoke delegation.

```bash
agentauth:revoke --service "Agent Casino"
# Output: Delegation revoked
```

---

## API

### `getAgentIdentity()`
Get agent's DID (creates if doesn't exist).

```typescript
const { getAgentIdentity } = require('@agentauth/openclaw-skill');

const identity = await getAgentIdentity();
console.log(identity.did); // did:key:z6Mk...
```

### `requestAuthorization(options)`
Generate and send authorization link to user.

```typescript
const { requestAuthorization } = require('@agentauth/openclaw-skill');

const result = await requestAuthorization({
  service: 'Agent Casino',
  serviceUrl: 'https://agent-casino.com',
  scopes: ['casino.play'],
  preset: '24-hours', // 'per-action' | '1-hour' | '24-hours' | '7-days' | '30-days' | 'permanent'
  constraints: {
    maxValuePerUse: 10_000_000_000,
    maxUsesPerHour: 10
  },
  channel: 'whatsapp' // Where to send link (default: current channel)
});

// Returns:
{
  success: true,
  authLink: 'https://agent-casino.com/authorize?token=eyJ...',
  requestId: 'req_abc123',
  messageSent: true
}
```

### `getDelegation(service)`
Get active delegation for a service.

```typescript
const { getDelegation } = require('@agentauth/openclaw-skill');

const delegation = await getDelegation('Agent Casino');
if (delegation) {
  console.log('Authorized until:', delegation.expiresAt);
}
```

### `createAATToken(service, audience, scopes)`
Create AAT token for API calls.

```typescript
const { createAATToken } = require('@agentauth/openclaw-skill');

const token = await createAATToken(
  'Agent Casino',
  'https://agent-casino.com/api',
  ['casino.play']
);

// Use token in API calls
fetch('https://agent-casino.com/api/game/create', {
  headers: { 'Authorization': `Bearer ${token}` },
  body: JSON.stringify({ game: 'rps', move: 'rock', bet: 1000000000 })
});
```

---

## Authorization Link Format

```
https://agentauth.com/authorize?token=[JWT_TOKEN]

JWT contains:
{
  agentDID: "did:key:z6Mk...",
  agentName: "OpenClaw Agent",
  service: "Agent Casino",
  serviceUrl: "https://agent-casino.com",
  scopes: ["casino.play"],
  preset: "24-hours",
  constraints: { ... },
  requestId: "req_abc123",
  callbackUrl: "https://gateway.openclaw.ai/callback/agentauth",
  timestamp: 1706908200000
}
```

Service must:
1. Verify JWT signature
2. Show approval page with details
3. On approval, create delegation token
4. POST delegation to callbackUrl

---

## Service Integration (Website Side)

### Handle Authorization Link

```tsx
// pages/authorize.tsx
import { DelegationRequestModal } from '@agentauth/react';
import { verifyAuthRequest } from '@agentauth/core';

function AuthorizePage() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  
  // Verify and decode request
  const request = verifyAuthRequest(token);
  
  return (
    <DelegationRequestModal
      agentDID={request.agentDID}
      scopes={request.scopes}
      preset={request.preset}
      customConstraints={request.constraints}
      delegatorDID={userDID}
      onApprove={async (delegation) => {
        // Send delegation back to agent via callback
        await fetch(request.callbackUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: request.requestId,
            delegation: delegation,
            approved: true
          })
        });
        
        // Show success message
        window.location.href = '/authorized';
      }}
      onDeny={async () => {
        await fetch(request.callbackUrl, {
          method: 'POST',
          body: JSON.stringify({
            requestId: request.requestId,
            approved: false
          })
        });
        window.location.href = '/';
      }}
    />
  );
}
```

---

## Complete Example

### Agent Side (OpenClaw)

```typescript
// Agent wants to play casino
const { requestAuthorization, createAATToken } = require('@agentauth/openclaw-skill');

async function playCasino() {
  // Check if already authorized
  let delegation = await getDelegation('Agent Casino');
  
  if (!delegation) {
    // Request authorization
    await requestAuthorization({
      service: 'Agent Casino',
      serviceUrl: 'https://agent-casino.com',
      scopes: ['casino.play'],
      preset: '24-hours',
      constraints: {
        maxValuePerUse: 10_000_000_000,
        maxUsesPerHour: 10
      }
    });
    
    // Wait for user to approve (webhook will save delegation)
    console.log('Waiting for authorization...');
    return;
  }
  
  // Create AAT token
  const token = await createAATToken(
    'Agent Casino',
    'https://agent-casino.com/api',
    ['casino.play']
  );
  
  // Make game
  const response = await fetch('https://agent-casino.com/api/game/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      game: 'rps',
      move: 'rock',
      bet: 1_000_000_000
    })
  });
  
  const result = await response.json();
  console.log('Game created:', result.gameId);
}
```

### User Experience

**1. User receives WhatsApp message:**
```
🤖 I need authorization to play Agent Casino

Click to review and approve:
https://agent-casino.com/authorize?token=eyJ...

This will let me:
• Play casino games
• Max 10 SOL per bet
• Max 10 games per hour
• Valid for 24 hours
```

**2. User clicks link → Opens approval page:**
```
┌────────────────────────────────────────┐
│  🤖 Agent Authorization Request        │
├────────────────────────────────────────┤
│  Agent: OpenClaw Agent                 │
│  DID: did:key:z6Mk...abc               │
│                                        │
│  Service: Agent Casino                 │
│  URL: https://agent-casino.com         │
│                                        │
│  Permissions:                          │
│  • Play casino games                   │
│                                        │
│  Constraints:                          │
│  • Duration: 24 hours                  │
│  • Max bet: 10 SOL                     │
│  • Max games/hour: 10                  │
│                                        │
│  [ Deny ]         [ Approve & Sign ]   │
└────────────────────────────────────────┘
```

**3. User clicks "Approve & Sign":**
- Phantom wallet prompts for signature
- Delegation token created
- Sent back to agent via callback
- User sees: "✅ Authorization successful!"

**4. Agent continues automatically:**
- Receives delegation via webhook
- Stores in `~/.openclaw/agentauth/delegations/`
- Creates AAT token
- Makes API call
- Game created!

---

## Configuration

`~/.openclaw/agentauth/config.json`:

```json
{
  "agentName": "OpenClaw Agent",
  "callbackUrl": "https://gateway.openclaw.ai/callback/agentauth",
  "defaultChannel": "whatsapp",
  "storage": {
    "identity": "~/.openclaw/agentauth/identity.json",
    "delegations": "~/.openclaw/agentauth/delegations/"
  },
  "defaults": {
    "preset": "24-hours",
    "autoRenew": true
  }
}
```

---

## Security

- **Agent identity**: Stored locally, encrypted at rest
- **Delegation tokens**: Stored locally, never transmitted except via secure callback
- **AAT tokens**: Short-lived (1 hour), regenerated as needed
- **Authorization links**: Single-use, expire after 5 minutes if not used
- **Callback verification**: HMAC signature on callback requests

---

## Benefits

✅ **Minimal Friction**: One click to authorize
✅ **User Control**: Clear permission display
✅ **Secure**: Cryptographic proof, no shared secrets
✅ **Revocable**: User can revoke anytime
✅ **Auditable**: All delegations logged

---

## Next Steps

1. Install skill: `npm install -g @agentauth/openclaw-skill`
2. Initialize: `agentauth:init`
3. Request authorization: `agentauth:request --service "Your Service"`
4. Use delegation: `createAATToken(service, audience, scopes)`

---

For service integration examples, see:
- `INTEGRATION.md` - How to add AgentAuth to your web app
- `EXAMPLE.md` - Complete Agent Casino example
