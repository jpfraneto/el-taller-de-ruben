# Benchmark del editor (2026-12-14 02:36)

Equipo: Apple M3 · 16 GB · darwin 25.6.0
Material: `npm run fixtures` (voz sintética de macOS con pausas conocidas). Segundos medidos dentro de la página.
«modelo» = cargar el oído (la 1ª vez incluye bajar ~80 MB por wrangler dev desde Hugging Face).

| navegador | video | total s | escuchar | modelo | transcribir | armar | salida s | MB | WER | inicio subtítulo | desfase A/V máx |
|---|---|---|---|---|---|---|---|---|---|---|---|
| chrome | vertical-30.mp4 (1ª vez) | 18.8 | 0.1 | 13.0 | 2.5 | 3.2 | 21.3 | 16.4 | 8.2 % | 65 ms | 35 ms |
| chrome | vertical-15.mp4 | 3.4 | 0.0 | 0.4 | 1.3 | 1.7 | 11.1 | 8.5 | 16.0 % | 94 ms | 35 ms |
| chrome | horizontal-30.mp4 | 6.2 | 0.1 | 0.5 | 2.4 | 3.2 | 21.3 | 14.8 | 8.2 % | 65 ms | 35 ms |
| chrome | iphone-30.mov | 6.4 | 0.1 | 0.4 | 2.7 | 3.2 | 21.3 | 16.3 | 8.2 % | 65 ms | 35 ms |
| chrome | vertical-60.mp4 | 12.9 | 0.1 | 0.4 | 5.3 | 7.0 | 46.6 | 35.8 | 10.4 % | 89 ms | 45 ms |
| chrome | horizontal-60.mp4 | 13.0 | 0.1 | 0.5 | 5.4 | 7.0 | 46.6 | 34.2 | 10.4 % | 89 ms | 45 ms |
| chrome | iphone-60.mov | 12.9 | 0.1 | 0.4 | 5.5 | 6.9 | 46.6 | 35.8 | 10.4 % | 89 ms | 43 ms |
| chrome | offline | 3.5 | 0.0 | 0.4 | 1.4 | 1.7 | – | – | – | – | – |
| webkit | vertical-30.mp4 (1ª vez) | 18.3 | 0.1 | 9.7 | 2.4 | 5.9 | 21.3 | 16.2 | 8.2 % | 65 ms | 35 ms |
| webkit | vertical-15.mp4 | 5.0 | 0.1 | 0.5 | 1.3 | 3.1 | 11.1 | 8.4 | 16.0 % | 94 ms | 35 ms |
| webkit | horizontal-30.mp4 | 14.0 | 0.3 | 0.6 | 2.5 | 10.6 | 21.3 | 14.7 | 8.2 % | 65 ms | 35 ms |
| webkit | iphone-30.mov | 9.0 | 0.1 | 0.5 | 2.5 | 5.8 | 21.3 | 16.2 | 8.2 % | 65 ms | 35 ms |
| webkit | vertical-60.mp4 | 19.2 | 0.2 | 0.5 | 5.5 | 12.9 | 46.6 | 35.4 | 10.4 % | 89 ms | 47 ms |
| webkit | horizontal-60.mp4 | 30.9 | 0.4 | 0.6 | 5.6 | 24.2 | 46.6 | 33.8 | 10.4 % | 89 ms | 47 ms |
| webkit | iphone-60.mov | 19.6 | 0.3 | 0.5 | 5.5 | 13.1 | 46.6 | 35.4 | 10.4 % | 89 ms | 40 ms |
| webkit | offline | 5.0 | 0.1 | 0.5 | 1.4 | 3.1 | – | – | – | – | – |
