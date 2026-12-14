import { Pool } from 'pg';

/**
 * DATABASE CONNECTION POOL SINGLETON
 * 
 * Optimized for low max_connections (current limit: 50) and multiple concurrent users.
 */

declare global {
    var pgPool: Pool | undefined;
}

const isProd = process.env.NODE_ENV === 'production';

const poolConfig = {
    connectionString: process.env.DATABASE_URL,
    // Keep max connections moderate per instance (server limit is 50).
    max: isProd ? 15 : 4,
    // Keep idle connections alive long enough to be reused across requests.
    // The previous 2s caused a brand-new connection (TCP+TLS handshake) on
    // almost every request, which made every page feel slow.
    idleTimeoutMillis: 30000,
    // Allow a bit more time to establish a connection under load.
    connectionTimeoutMillis: 10000,
    // Recycle connections after many uses to avoid leaks, but not too often.
    maxUses: 7500,
    keepAlive: true,
};

// Singleton initialization
let pool: Pool;
if (global.pgPool) {
    pool = global.pgPool;
} else {
    pool = new Pool(poolConfig);

    // Error handling - ONLY attach once per pool instance
    pool.on('error', (err: Error) => {
        console.error('[Database] Unexpected pool error:', err);
    });

    if (!isProd) {
        global.pgPool = pool;
    }
}

export default () => pool;
