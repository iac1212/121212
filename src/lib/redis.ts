import { Redis } from '@upstash/redis';

// Initialize Upstash Redis client
// These variables must be set in the AI Studio environment settings
const redisUrl = import.meta.env.VITE_UPSTASH_REDIS_REST_URL || 'https://placeholder.upstash.io';
const redisToken = import.meta.env.VITE_UPSTASH_REDIS_REST_TOKEN || 'placeholder-token';

export const redis = new Redis({
  url: redisUrl,
  token: redisToken,
});

// Helper to check if Redis is configured
export const isRedisConfigured = () => {
  return import.meta.env.VITE_UPSTASH_REDIS_REST_URL && import.meta.env.VITE_UPSTASH_REDIS_REST_TOKEN;
};
