// Auto-discovered Prisma config delegates to the guarded staging-only config.
// Prisma database-changing commands remain disabled until a wrapper can pass
// the mandatory confirmation flag without forwarding an unsupported CLI flag.
export { default } from './prisma7.config.mjs';
