// How much one person may do in a minute, in one company. cloudflare.config.ts sets the rate limiters from these numbers,
// and src/security/limits.ts names them in its refusals, so the two always agree. No Worker code here: cf reads this
// file in Node.

export const MAX_CALLS_PER_MINUTE = 120;
export const MAX_CHANGES_PER_MINUTE = 30;
