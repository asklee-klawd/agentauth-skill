# AgentAuth OpenClaw Skill

**Minimal friction agent authorization for OpenClaw agents.**

One-click authorization links. No complex flows. Just click → approve → done.

## Quick Start

### Install Skill

```bash
npm install -g @agentauth/openclaw-skill
```

### Request Authorization

```javascript
const { requestAuthorization } = require('@agentauth/openclaw-skill');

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

// Agent automatically sends link to user via WhatsApp
// User clicks link → approves → agent can act
```

## User Experience

**1. User receives message:**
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

**2. User clicks link → Opens approval page**

**3. User reviews permissions and approves**

**4. Agent receives delegation and continues automatically**

---

## Features

✅ **Minimal Friction** - One click to authorize  
✅ **Clear Permissions** - User sees exactly what agent can do  
✅ **Secure** - Cryptographic proof, no shared secrets  
✅ **Revocable** - User can revoke anytime  
✅ **Automatic** - Agent handles everything after approval

---

## Documentation

- **[SKILL.md](./SKILL.md)** - Complete skill documentation (agent side)
- **[INTEGRATION.md](./INTEGRATION.md)** - Service integration guide (website side)

---

## How It Works

```
┌─────────────────────────────────────────────────────┐
│  1. Agent Requests Authorization                    │
│     requestAuthorization({ service, scopes, ... })  │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  2. Skill Generates Link                            │
│     https://service.com/authorize?token=eyJ...      │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  3. Agent Sends Link to User (WhatsApp)             │
│     "Click to authorize me for Agent Casino"        │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  4. User Clicks Link → Opens Approval Page          │
│     Shows: Agent DID, Service, Scopes, Constraints  │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  5. User Approves & Signs (Phantom Wallet)          │
│     Creates delegation token with user signature    │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  6. Service Sends Delegation to Agent (Callback)    │
│     POST to: https://gateway.openclaw.ai/callback   │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  7. Agent Stores Delegation Locally                 │
│     ~/.openclaw/agentauth/delegations/casino.json   │
└───────────────────┬─────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  8. Agent Can Now Act!                              │
│     Creates AAT tokens, makes API calls, etc.       │
└─────────────────────────────────────────────────────┘
```

---

## API

### `getAgentIdentity()`
Get or create agent's DID.

### `requestAuthorization(options)`
Generate and send authorization link to user.

### `getDelegation(service)`
Get active delegation for a service.

### `createAATToken(service, audience, scopes)`
Create AAT token for API calls.

### `getAllDelegations()`
List all active delegations.

### `revokeDelegation(service)`
Revoke a delegation.

---

## Commands

```bash
# Initialize agent identity
agentauth:init

# Request authorization
agentauth:request \
  --service "Agent Casino" \
  --url "https://agent-casino.com" \
  --scopes "casino.play" \
  --preset "24-hours" \
  --max-bet "10000000000"

# Show active delegations
agentauth:status

# Revoke delegation
agentauth:revoke --service "Agent Casino"
```

---

## Service Integration

Services must handle the authorization link. See [INTEGRATION.md](./INTEGRATION.md) for complete guide.

Quick example:

```tsx
// pages/authorize.tsx
import { DelegationRequestModal } from '@agentauth/react';

export default function AuthorizePage() {
  const request = decodeAuthLink();
  
  return (
    <DelegationRequestModal
      agentDID={request.agentDID}
      scopes={request.scopes}
      preset={request.preset}
      customConstraints={request.constraints}
      delegatorDID={userDID}
      onApprove={(delegation) => {
        // Send back to agent
        sendToCallback(request.callbackUrl, delegation);
      }}
    />
  );
}
```

---

## License

MIT
