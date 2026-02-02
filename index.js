import { AgentIdentity, AATToken, createDelegation } from '@agentauth/core';
import jwt from 'jsonwebtoken';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

// Storage paths
const AGENTAUTH_DIR = path.join(os.homedir(), '.openclaw', 'agentauth');
const IDENTITY_PATH = path.join(AGENTAUTH_DIR, 'identity.json');
const DELEGATIONS_DIR = path.join(AGENTAUTH_DIR, 'delegations');
const CONFIG_PATH = path.join(AGENTAUTH_DIR, 'config.json');

// Ensure directories exist
await fs.mkdir(DELEGATIONS_DIR, { recursive: true });

/**
 * Get or create agent identity
 */
export async function getAgentIdentity() {
  try {
    // Try to load existing identity
    const data = await fs.readFile(IDENTITY_PATH, 'utf8');
    const identityData = JSON.parse(data);
    return await AgentIdentity.fromJSON(identityData);
  } catch (error) {
    // Create new identity
    const identity = await AgentIdentity.create({
      metadata: { name: 'OpenClaw Agent' }
    });
    
    // Save identity
    await fs.writeFile(
      IDENTITY_PATH,
      JSON.stringify(identity.toJSON(), null, 2)
    );
    
    console.log(`✅ Agent identity created: ${identity.did}`);
    return identity;
  }
}

/**
 * Get configuration
 */
async function getConfig() {
  try {
    const data = await fs.readFile(CONFIG_PATH, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    // Default config
    const defaultConfig = {
      agentName: 'OpenClaw Agent',
      callbackUrl: 'https://gateway.openclaw.ai/callback/agentauth',
      defaultChannel: 'whatsapp',
      defaults: {
        preset: '24-hours',
        autoRenew: true
      }
    };
    
    await fs.writeFile(CONFIG_PATH, JSON.stringify(defaultConfig, null, 2));
    return defaultConfig;
  }
}

/**
 * Request authorization from user
 */
export async function requestAuthorization(options) {
  const {
    service,
    serviceUrl,
    scopes,
    preset = '24-hours',
    constraints = {},
    channel
  } = options;
  
  // Get agent identity
  const identity = await getAgentIdentity();
  const config = await getConfig();
  
  // Create authorization request
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const request = {
    agentDID: identity.did,
    agentName: config.agentName,
    service,
    serviceUrl,
    scopes,
    preset,
    constraints,
    requestId,
    callbackUrl: config.callbackUrl,
    timestamp: Date.now()
  };
  
  // Sign request with JWT
  const token = jwt.sign(request, identity.exportPrivateKey(), {
    algorithm: 'HS256',
    expiresIn: '5m' // Link expires in 5 minutes
  });
  
  // Generate authorization link (goes to agentauth.com, NOT service domain)
  const authLink = `https://agentauth.com/authorize?token=${token}`;
  
  // Save pending request
  await fs.writeFile(
    path.join(DELEGATIONS_DIR, `${requestId}.pending.json`),
    JSON.stringify(request, null, 2)
  );
  
  // Send link to user via messaging
  const message = formatAuthMessage(service, scopes, constraints, preset, authLink);
  await sendToUser(message, channel || config.defaultChannel);
  
  return {
    success: true,
    authLink,
    requestId,
    messageSent: true
  };
}

/**
 * Format authorization message for user
 */
function formatAuthMessage(service, scopes, constraints, preset, link) {
  const parts = [
    `🤖 I need authorization to use ${service}`,
    '',
    'Click to review and approve:',
    link,
    '',
    'This will let me:'
  ];
  
  // Add scopes
  scopes.forEach(scope => {
    parts.push(`• ${scope.replace(/\./g, ' ')}`);
  });
  
  // Add constraints
  if (constraints.maxValuePerUse) {
    parts.push(`• Max ${constraints.maxValuePerUse / 1e9} SOL per action`);
  }
  if (constraints.maxUsesPerHour) {
    parts.push(`• Max ${constraints.maxUsesPerHour} actions per hour`);
  }
  
  // Add duration
  const durations = {
    'per-action': 'Single action only',
    '1-hour': 'Valid for 1 hour',
    '24-hours': 'Valid for 24 hours',
    '7-days': 'Valid for 7 days',
    '30-days': 'Valid for 30 days',
    'permanent': 'Permanent authorization'
  };
  parts.push(`• ${durations[preset] || `Valid for ${preset}`}`);
  
  return parts.join('\n');
}

/**
 * Send message to user
 */
async function sendToUser(message, channel) {
  // This will use OpenClaw's messaging system
  // For now, just log (OpenClaw will intercept this)
  console.log('[AgentAuth] Sending to user:', message);
  
  // In OpenClaw, this would be:
  // await openclaw.message.send({ channel, message });
}

/**
 * Handle delegation callback (webhook from service)
 */
export async function handleCallback(data) {
  const { requestId, delegation, approved } = data;
  
  if (!approved) {
    // User denied
    console.log(`❌ Authorization denied for request ${requestId}`);
    
    // Clean up pending request
    await fs.unlink(path.join(DELEGATIONS_DIR, `${requestId}.pending.json`));
    return { success: false, reason: 'denied' };
  }
  
  // Save delegation
  const serviceName = delegation.scopes[0].split('.')[0]; // e.g., "casino" from "casino.play"
  const delegationPath = path.join(DELEGATIONS_DIR, `${serviceName}.json`);
  
  await fs.writeFile(delegationPath, JSON.stringify(delegation, null, 2));
  
  // Clean up pending request
  try {
    await fs.unlink(path.join(DELEGATIONS_DIR, `${requestId}.pending.json`));
  } catch (e) {
    // Ignore if already deleted
  }
  
  console.log(`✅ Authorization received for ${serviceName}`);
  await sendToUser(`✅ Authorization successful! I can now use ${serviceName}.`, 'whatsapp');
  
  return { success: true };
}

/**
 * Get delegation for a service
 */
export async function getDelegation(serviceName) {
  try {
    const data = await fs.readFile(
      path.join(DELEGATIONS_DIR, `${serviceName.toLowerCase().replace(/\s+/g, '-')}.json`),
      'utf8'
    );
    const delegation = JSON.parse(data);
    
    // Check if expired
    if (delegation.expiresAt && delegation.expiresAt < Date.now()) {
      console.log(`⚠️  Delegation for ${serviceName} has expired`);
      return null;
    }
    
    return delegation;
  } catch (error) {
    return null;
  }
}

/**
 * Create AAT token for API calls
 */
export async function createAATToken(serviceName, audience, scopes) {
  const identity = await getAgentIdentity();
  const delegation = await getDelegation(serviceName);
  
  if (!delegation) {
    throw new Error(`No active delegation for ${serviceName}. Request authorization first.`);
  }
  
  const token = await AATToken.create({
    identity,
    delegator: delegation.delegatorDID,
    audience,
    scopes,
    delegationChain: [delegation],
    expiresIn: '1h'
  });
  
  return token;
}

/**
 * Get all active delegations
 */
export async function getAllDelegations() {
  const files = await fs.readdir(DELEGATIONS_DIR);
  const delegations = [];
  
  for (const file of files) {
    if (file.endsWith('.json') && !file.includes('.pending.')) {
      const data = await fs.readFile(path.join(DELEGATIONS_DIR, file), 'utf8');
      const delegation = JSON.parse(data);
      
      // Check if not expired
      if (!delegation.expiresAt || delegation.expiresAt > Date.now()) {
        delegations.push({
          service: file.replace('.json', ''),
          delegation
        });
      }
    }
  }
  
  return delegations;
}

/**
 * Revoke delegation
 */
export async function revokeDelegation(serviceName) {
  const filePath = path.join(
    DELEGATIONS_DIR,
    `${serviceName.toLowerCase().replace(/\s+/g, '-')}.json`
  );
  
  try {
    await fs.unlink(filePath);
    console.log(`✅ Delegation revoked for ${serviceName}`);
    return { success: true };
  } catch (error) {
    console.log(`❌ No delegation found for ${serviceName}`);
    return { success: false, error: 'not_found' };
  }
}

// CLI Commands (for OpenClaw)
export const commands = {
  'agentauth:init': async () => {
    const identity = await getAgentIdentity();
    console.log(`Agent DID: ${identity.did}`);
  },
  
  'agentauth:request': async (args) => {
    const result = await requestAuthorization({
      service: args.service,
      serviceUrl: args.url,
      scopes: args.scopes.split(','),
      preset: args.preset || '24-hours',
      constraints: {
        maxValuePerUse: args['max-bet'] ? parseInt(args['max-bet']) : undefined,
        maxUsesPerHour: args['max-per-hour'] ? parseInt(args['max-per-hour']) : undefined
      }
    });
    
    console.log(`✅ Authorization link sent: ${result.authLink}`);
  },
  
  'agentauth:status': async () => {
    const delegations = await getAllDelegations();
    
    if (delegations.length === 0) {
      console.log('No active delegations');
      return;
    }
    
    console.log('Active Delegations:');
    delegations.forEach(({ service, delegation }, i) => {
      console.log(`\n${i + 1}. ${service}`);
      console.log(`   Scopes: ${delegation.scopes.join(', ')}`);
      if (delegation.expiresAt) {
        console.log(`   Expires: ${new Date(delegation.expiresAt).toLocaleString()}`);
      }
      if (delegation.constraints) {
        const c = delegation.constraints;
        if (c.maxValuePerUse) console.log(`   Max value/use: ${c.maxValuePerUse}`);
        if (c.maxUsesPerHour) console.log(`   Max uses/hour: ${c.maxUsesPerHour}`);
      }
    });
  },
  
  'agentauth:revoke': async (args) => {
    await revokeDelegation(args.service);
  }
};

export default {
  getAgentIdentity,
  requestAuthorization,
  handleCallback,
  getDelegation,
  createAATToken,
  getAllDelegations,
  revokeDelegation,
  commands
};
