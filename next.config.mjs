/** @type {import('next').NextConfig} */
const nextConfig = {
  // O SDK do MCP abre processos filhos (o Lobot) e o better-sqlite3 é nativo: ficam fora do bundle do servidor.
  experimental: { serverComponentsExternalPackages: ['@modelcontextprotocol/sdk', 'better-sqlite3'] },
  poweredByHeader: false,
};

export default nextConfig;
