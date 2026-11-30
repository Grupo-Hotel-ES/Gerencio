import type { RotaCalculada } from '@/data/rotas';

export type CoresMapa = {
  rota: string;
  selo: string;
  textoSelo: string;
  partida: string;
  textoPartida: string;
};

export type OrigemMapa = {
  nome: string;
  endereco?: string;
  latitude: number;
  longitude: number;
};

// Coordenada padrão (São José dos Campos — CenterVale) caso o restaurante ainda não tenha endereço geocodificado
const ORIGEM_PADRAO_SJC: OrigemMapa = {
  nome: 'Restaurante',
  latitude: -23.1995,
  longitude: -45.8805,
};

/**
 * Página com o mapa do OpenStreetMap (Leaflet):
 * - Quando `rota` existe: exibe o traçado da rota, o restaurante e as paradas numeradas.
 * - Quando `rota` é null: exibe o mapa centralizado no restaurante até que uma rota seja formada.
 */
export function htmlDoMapa(
  rota: RotaCalculada | null,
  cores: CoresMapa,
  origemRestaurante?: OrigemMapa | null,
) {
  const origemInicial = rota?.origem ?? origemRestaurante ?? ORIGEM_PADRAO_SJC;
  // "<" escapado para os dados não fecharem a tag <script> antes da hora
  const dados = JSON.stringify({ rota, cores, origemInicial }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html, body, #mapa { height: 100%; margin: 0; }
  .marcador { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px;
    border-radius: 8px; font: 600 14px system-ui, sans-serif; box-shadow: 0 1px 4px rgba(0, 0, 0, .35); }
</style>
</head>
<body>
<div id="mapa"></div>
<script>
  const { rota, cores, origemInicial } = ${dados};
  const mapa = L.map('mapa', { zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);

  const marcador = (texto, fundo, cor) => L.divIcon({
    className: '',
    html: '<div class="marcador" style="background:' + fundo + ';color:' + cor + '">' + texto + '</div>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });

  if (rota && Array.isArray(rota.geometria) && rota.geometria.length > 0) {
    const linha = L.polyline(rota.geometria, { color: cores.rota, weight: 5, opacity: 0.85 }).addTo(mapa);
    L.marker([rota.origem.latitude, rota.origem.longitude], { icon: marcador('R', cores.partida, cores.textoPartida) })
      .bindTooltip(rota.origem.nome).addTo(mapa);
    rota.paradas.forEach((parada, i) => {
      L.marker([parada.latitude, parada.longitude], { icon: marcador(String(i + 1), cores.selo, cores.textoSelo) })
        .bindTooltip('#' + parada.pedidoId + ' • ' + (parada.cliente || '') + '<br>' + parada.endereco).addTo(mapa);
    });
    mapa.fitBounds(linha.getBounds(), { padding: [32, 32] });
  } else {
    const lat = Number(origemInicial.latitude) || -23.1995;
    const lon = Number(origemInicial.longitude) || -45.8805;
    mapa.setView([lat, lon], 15);
    const dica = origemInicial.endereco
      ? (origemInicial.nome + '<br>' + origemInicial.endereco)
      : (origemInicial.nome || 'Restaurante');
    L.marker([lat, lon], { icon: marcador('R', cores.partida, cores.textoPartida) })
      .bindTooltip(dica, { permanent: false }).addTo(mapa);
  }
</script>
</body>
</html>`;
}
