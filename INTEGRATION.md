# Service Integration Guide

How to add AgentAuth authorization to your web service.

## Overview

**Authorization happens on agentauth.com, NOT on your domain.** This builds trust.

When agent requests authorization:
1. Agent generates link to `https://agentauth.com/authorize?token=...`
2. User clicks link → Opens AgentAuth approval page (trusted, neutral domain)
3. User reviews permissions and approves
4. AgentAuth sends delegation to agent via callback URL

**Your service needs:**
- Nothing on the frontend (authorization page hosted on agentauth.com)
- Optional: Receive notification when user authorizes (webhook)
- Verify AAT tokens in your API endpoints

---

## Step 1: Verify AAT Tokens in Your API

When agent makes requests, verify the AAT token:

```bash
npm install @agentauth/core
```

```typescript
// In your API endpoint
import { AATToken } from '@agentauth/core';

app.post('/api/game/create', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (!token) {
    return res.status(401).json({ error: 'Missing authorization' });
  }

  try {
    // Verify token
    const verified = await AATToken.verify(token, {
      audience: 'https://agent-casino.com/api',
      requiredScopes: ['casino.play']
    });

    // Check constraints
    const { delegation } = verified.delegationChain[0];
    const { bet } = req.body;
    
    if (delegation.constraints.maxValuePerUse && bet > delegation.constraints.maxValuePerUse) {
      return res.status(403).json({ error: 'Bet exceeds limit' });
    }

    // Process request
    const result = await createGame(verified.getAgent(), bet);
    res.json(result);
  } catch (error) {
    res.status(403).json({ error: 'Invalid authorization' });
  }
});
```

---

## Step 2 (Optional): Receive Authorization Webhooks

If you want to know when users authorize agents, set up a webhook:

```typescript
// pages/api/agentauth/webhook.ts
export default async function handler(req, res) {
  const { requestId, agentDID, userDID, scopes, approved } = req.body;

  if (approved) {
    // Log authorization
    console.log(`User ${userDID} authorized agent ${agentDID} with scopes: ${scopes}`);
    
    // Optional: Store in database, send email, etc.
  }

  res.json({ success: true });
}
```

---

## ~~Step 2: Create Authorization Page~~

**NOT NEEDED!** Authorization page is hosted on agentauth.com.

~~Here's what it would look like if you hosted it:~~

```tsx
// pages/authorize.tsx (Next.js) or similar
import { useState, useEffect } from 'react';
import { DelegationRequestModal } from '@agentauth/react';
import { createDelegation } from '@agentauth/core';
import jwt from 'jsonwebtoken';

export default function AuthorizePage() {
  const [request, setRequest] = useState(null);
  const [error, setError] = useState(null);
  const [userDID, setUserDID] = useState(null);

  useEffect(() => {
    // Get token from URL
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    
    if (!token) {
      setError('Missing authorization token');
      return;
    }

    try {
      // Decode JWT (don't verify signature here - just decode)
      const decoded = jwt.decode(token);
      
      // Verify not expired
      if (decoded.timestamp + (5 * 60 * 1000) < Date.now()) {
        setError('Authorization link has expired. Request a new one.');
        return;
      }
      
      setRequest(decoded);
      
      // Get user's DID (from wallet, session, etc.)
      getUserDID().then(setUserDID);
    } catch (e) {
      setError('Invalid authorization token');
    }
  }, []);

  const handleApprove = async (delegation) => {
    try {
      // Send delegation back to agent via callback
      const response = await fetch(request.callbackUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: request.requestId,
          delegation: delegation,
          approved: true
        })
      });

      if (!response.ok) {
        throw new Error('Failed to send delegation to agent');
      }

      // Show success and redirect
      window.location.href = '/authorized';
    } catch (error) {
      console.error('Failed to approve:', error);
      setError('Failed to authorize agent. Please try again.');
    }
  };

  const handleDeny = async () => {
    try {
      await fetch(request.callbackUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: request.requestId,
          approved: false
        })
      });

      window.location.href = '/';
    } catch (error) {
      console.error('Failed to deny:', error);
      window.location.href = '/';
    }
  };

  if (error) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h1>⚠️ {error}</h1>
        <button onClick={() => window.location.href = '/'}>
          Go Back
        </button>
      </div>
    );
  }

  if (!request || !userDID) {
    return <div>Loading...</div>;
  }

  return (
    <DelegationRequestModal
      agentDID={request.agentDID}
      scopes={request.scopes}
      preset={request.preset}
      customConstraints={request.constraints}
      delegatorDID={userDID}
      signerCallback={signWithWallet} // Your wallet integration
      onApprove={handleApprove}
      onDeny={handleDeny}
    />
  );
}

// Get user's DID (implement based on your auth system)
async function getUserDID() {
  // Example: From connected wallet
  if (window.solana?.publicKey) {
    return `did:solana:${window.solana.publicKey.toString()}`;
  }
  
  // Or from your auth session
  const session = await fetch('/api/auth/session').then(r => r.json());
  return session.userDID;
}

// Sign delegation with user's wallet
async function signWithWallet(delegation) {
  // Sign with Phantom
  const message = new TextEncoder().encode(JSON.stringify(delegation));
  const signature = await window.solana.signMessage(message);
  
  return {
    ...delegation,
    proof: {
      ...delegation.proof,
      walletSignature: Buffer.from(signature.signature).toString('hex')
    }
  };
}
```

---

## Step 3: Success Page

```tsx
// pages/authorized.tsx
export default function AuthorizedPage() {
  return (
    <div style={styles.container}>
      <h1 style={styles.title}>✅ Authorization Successful!</h1>
      <p style={styles.description}>
        The agent has been authorized and can now act on your behalf.
      </p>
      <p style={styles.info}>
        You can revoke this authorization at any time from your settings.
      </p>
      <button 
        onClick={() => window.location.href = '/'}
        style={styles.button}
      >
        Continue to App
      </button>
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '600px',
    margin: '4rem auto',
    padding: '2rem',
    textAlign: 'center' as const
  },
  title: {
    color: '#22c55e',
    fontSize: '2rem',
    marginBottom: '1rem'
  },
  description: {
    fontSize: '1.2rem',
    marginBottom: '1rem',
    color: '#666'
  },
  info: {
    fontSize: '0.9rem',
    marginBottom: '2rem',
    color: '#999'
  },
  button: {
    padding: '1rem 2rem',
    background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    border: 'none',
    borderRadius: '8px',
    color: 'white',
    fontSize: '1rem',
    fontWeight: 600,
    cursor: 'pointer'
  }
};
```

---

## Step 4: Add Route

```typescript
// next.config.js or routes config
// Make sure /authorize route is public (no auth required)

export const publicRoutes = [
  '/authorize',
  '/authorized'
];
```

---

## Alternative: Popup Flow

Instead of redirecting, open in popup:

```tsx
// In your app
function requestAuthorization() {
  const authWindow = window.open(
    authLink,
    'Agent Authorization',
    'width=500,height=700'
  );

  // Listen for completion
  window.addEventListener('message', (event) => {
    if (event.data.type === 'authorization-complete') {
      authWindow.close();
      onAuthorized();
    }
  });
}

// In authorization page
function handleApprove(delegation) {
  // Send to agent...
  
  // Notify parent window
  if (window.opener) {
    window.opener.postMessage({ type: 'authorization-complete' }, '*');
  }
}
```

---

## Callback Endpoint (Alternative)

If you want to receive callbacks on your backend instead:

```typescript
// pages/api/agentauth/callback.ts
import type { NextApiRequest, NextApiResponse } from 'next';
import { verifyAgent } from '@agentauth/react';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { requestId, delegation, approved } = req.body;

  if (!approved) {
    // Log denial
    console.log(`Authorization denied: ${requestId}`);
    return res.json({ success: true });
  }

  // Verify delegation is valid
  try {
    // Store delegation for this user/agent pair
    await storeDelegation(delegation);
    
    // Forward to agent's callback URL
    const agentCallbackUrl = getAgentCallbackUrl(requestId);
    await fetch(agentCallbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, delegation, approved })
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Callback error:', error);
    res.status(500).json({ error: 'Failed to process callback' });
  }
}
```

---

## Link Format Summary

```
https://your-service.com/authorize?token=eyJ...

Token contains:
{
  agentDID: "did:key:z6Mk...",
  agentName: "OpenClaw Agent",
  service: "Your Service",
  serviceUrl: "https://your-service.com",
  scopes: ["action.perform"],
  preset: "24-hours",
  constraints: {
    maxValuePerUse: 10000000000,
    maxUsesPerHour: 10
  },
  requestId: "req_123",
  callbackUrl: "https://gateway.openclaw.ai/callback/agentauth",
  timestamp: 1706908200000
}
```

---

## Testing

### 1. Generate Test Link

```typescript
import jwt from 'jsonwebtoken';

const testRequest = {
  agentDID: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK',
  agentName: 'Test Agent',
  service: 'Agent Casino',
  serviceUrl: 'http://localhost:3000',
  scopes: ['casino.play'],
  preset: '24-hours',
  constraints: {
    maxValuePerUse: 10_000_000_000,
    maxUsesPerHour: 10
  },
  requestId: 'req_test_123',
  callbackUrl: 'http://localhost:3001/callback',
  timestamp: Date.now()
};

const token = jwt.sign(testRequest, 'test-secret', { expiresIn: '5m' });
const testLink = `http://localhost:3000/authorize?token=${token}`;

console.log('Test link:', testLink);
```

### 2. Mock Callback

```typescript
// Test callback endpoint
app.post('/callback', (req, res) => {
  console.log('Received callback:', req.body);
  res.json({ success: true });
});
```

---

## Security Checklist

- ✅ Verify JWT signature (optional, but recommended)
- ✅ Check timestamp not expired (5 min window)
- ✅ Show clear permission details to user
- ✅ Require wallet signature for approval
- ✅ Use HTTPS for callback URLs
- ✅ Validate requestId format
- ✅ Rate limit authorization attempts
- ✅ Log all authorization events

---

## Complete Example Project

See `/examples/agent-casino` for full implementation showing:
- Authorization page
- Wallet integration
- Delegation creation
- Callback handling
- Backend verification
- Agent usage

---

## Questions?

- Check `SKILL.md` for agent-side usage
- Check `packages/react/README.md` for component docs
- Open issue on GitHub for support
