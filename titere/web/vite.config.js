import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// La escena se construye a archivos estáticos. Para publicarla, `npm run build` y luego titere/publicar-escena.sh
// la copia a puerta/puerta/ (la puerta de turuben.cl).
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { outDir: "dist", assetsDir: "escena", chunkSizeWarningLimit: 1500 },
  server: { proxy: { "/avance": "https://turuben.cl" } },
});
