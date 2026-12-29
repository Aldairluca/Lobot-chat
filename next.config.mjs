/** @type {import('next').NextConfig} */
const nextConfig = {
  // O SDK do MCP abre processos filhos (o Lobot); deixa fora do bundle do servidor.
  experimental: { serverComponentsExternalPackages: ['@modelcontextprotocol/sdk', 'exceljs'] },
  poweredByHeader: false,
};

export default nextConfig;
