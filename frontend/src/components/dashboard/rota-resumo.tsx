import * as Clipboard from 'expo-clipboard';
import { openBrowserAsync } from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { QrCode } from '@/components/dashboard/qr-code';
import { SeloNumero } from '@/components/dashboard/rota-paradas';
import { Aviso, Botao, Cartao, Chip, Divisor, Icone, Texto } from '@/components/dashboard/ui';
import { Espacamento, Raio } from '@/constants/tokens';
import { formatarDistancia, type Parada, type PontoPartida, type RotaCalculada } from '@/data/rotas';
import { useCores } from '@/hooks/use-cores';
import type { ResultadoExportacaoRota } from '@/services/api-rotas';

type Props = {
  partida: PontoPartida | null;
  paradas: Parada[];
  /** Rota calculada para a sequência atual (null se ainda não visualizada ou se mudou). */
  rota: RotaCalculada | null;
  onExportar: () => void;
  onExportarTodas?: () => void;
  totalRotasDistribuidas?: number;
  exportando: boolean;
  calculando?: boolean;
  /** Resultado da última exportação individual. */
  exportada: ResultadoExportacaoRota | null;
  /** Lista completa quando o usuário clicou em "Exportar todas as rotas". */
  exportadas?: ResultadoExportacaoRota[];
  onFecharExportacao: () => void;
};

/** Paradas, distância, duração, a sequência Saída → 1 → 2 → 3 e a exportação para o Google Maps. */
export function RotaResumo({
  partida,
  paradas,
  rota,
  onExportar,
  onExportarTodas,
  totalRotasDistribuidas = 0,
  exportando,
  calculando = false,
  exportada,
  exportadas = [],
  onFecharExportacao,
}: Props) {
  const cores = useCores();
  const [copiadoUrl, setCopiadoUrl] = useState<string | null>(null);
  const [indiceExportadaAtiva, setIndiceExportadaAtiva] = useState(0);

  const listaExportadas = exportadas.length > 0 ? exportadas : exportada ? [exportada] : [];

  const copiar = async (url: string) => {
    await Clipboard.setStringAsync(url);
    setCopiadoUrl(url);
    setTimeout(() => setCopiadoUrl(null), 2500);
  };

  if (listaExportadas.length > 0) {
    const idxSeguro = Math.min(indiceExportadaAtiva, listaExportadas.length - 1);
    const ativa = listaExportadas[idxSeguro]!;
    const listaPedidos = ativa.pedidoIds.map((id) => '#' + id).join(', ');
    const textoAviso = ativa.nomeEntregador
      ? `Entregador: ${ativa.nomeEntregador} • Pedidos: ${listaPedidos}`
      : `Pedidos: ${listaPedidos}`;

    return (
      <Cartao style={styles.cartao}>
        <Texto tamanho={18} peso={500}>
          {listaExportadas.length > 1
            ? `${listaExportadas.length} rotas exportadas`
            : 'Rota exportada'}
        </Texto>

        {listaExportadas.length > 1 && (
          <>
            <Texto tamanho={13} cor="textoSecundario">
              Selecione o entregador abaixo para visualizar o QR Code e o link da rota correspondente:
            </Texto>
            <View style={styles.abasExportadas}>
              {listaExportadas.map((item, idx) => (
                <Chip
                  key={`${item.entregadorId ?? idx}-${item.pedidoIds.join(',')}`}
                  rotulo={`${item.nomeEntregador ?? `Rota ${idx + 1}`} (${item.pedidoIds.map((id) => '#' + id).join(', ')})`}
                  ativo={idxSeguro === idx}
                  onPress={() => setIndiceExportadaAtiva(idx)}
                />
              ))}
            </View>
          </>
        )}

        <Aviso
          icone="motoboy"
          titulo={
            ativa.pedidoIds.length === 1
              ? 'Pedido saiu para entrega'
              : `${ativa.pedidoIds.length} pedidos saíram para entrega`
          }
          texto={textoAviso}
        />
        <Texto peso={500} style={styles.centro}>
          {ativa.nomeEntregador
            ? `Escaneie para abrir a rota de ${ativa.nomeEntregador} no Google Maps`
            : 'Escaneie para abrir a rota no Google Maps'}
        </Texto>
        <QrCode valor={ativa.url} />
        <Texto tamanho={12} cor="textoSecundario" selectable numberOfLines={2} style={[styles.link, { borderColor: cores.borda }]}>
          {ativa.url}
        </Texto>
        <View style={styles.acoes}>
          <Botao
            rotulo={copiadoUrl === ativa.url ? 'Link copiado' : 'Copiar link'}
            icone="copiar"
            variante="primario"
            onPress={() => copiar(ativa.url)}
          />
          <Botao
            rotulo="Abrir no Google Maps"
            icone="mapa"
            onPress={() => openBrowserAsync(ativa.url)}
          />
          <Botao
            rotulo="Planejar outra rota"
            onPress={() => {
              setIndiceExportadaAtiva(0);
              onFecharExportacao();
            }}
          />
        </View>
      </Cartao>
    );
  }

  return (
    <Cartao style={styles.cartao}>
      <View style={styles.numeros}>
        <Dado rotulo="Paradas" valor={String(paradas.length)} />
        <Dado rotulo="Distância" valor={rota ? formatarDistancia(rota.distanciaKm) : '—'} />
        <Dado rotulo="Duração" valor={rota ? rota.duracaoMinutos + ' min' : '—'} />
      </View>
      <Divisor />
      <View style={styles.sequencia}>
        <Icone nome="loja" />
        <Texto tamanho={13}>{partida?.nome ?? 'Restaurante'}</Texto>
        {paradas.map((parada, i) => (
          <View key={parada.id} style={styles.passo}>
            <Icone nome="setaDireita" tamanho={14} />
            <SeloNumero numero={i + 1} tamanho={28} />
          </View>
        ))}
      </View>
      <Texto tamanho={13} cor="textoSecundario">
        {rota
          ? 'Distância e duração pelas vias (OpenStreetMap), sem trânsito em tempo real.'
          : 'Visualize a rota no mapa para ver a distância e a duração.'}
      </Texto>
      <Divisor />
      <View style={styles.acoes}>
        <Botao
          rotulo={exportando ? 'Exportando…' : 'Exportar rota atual'}
          icone="setaDireita"
          variante={totalRotasDistribuidas > 1 ? 'secundario' : 'primario'}
          disabled={exportando || calculando || paradas.length === 0}
          onPress={onExportar}
        />
        {onExportarTodas && totalRotasDistribuidas > 1 && (
          <Botao
            rotulo={
              exportando
                ? 'Exportando todas…'
                : `Exportar todas as rotas (${totalRotasDistribuidas})`
            }
            icone="motoboy"
            variante="primario"
            disabled={exportando || calculando}
            onPress={onExportarTodas}
          />
        )}
      </View>
      <Texto tamanho={13} cor="textoSecundario">
        Gera o link do Google Maps com a rota completa, vincula o entregador selecionado e marca os pedidos como &quot;saiu para entrega&quot;.
      </Texto>
    </Cartao>
  );
}

function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View style={styles.dado}>
      <Texto tamanho={13} cor="textoSecundario">{rotulo}</Texto>
      <Texto tamanho={20} peso={600}>{valor}</Texto>
    </View>
  );
}

const styles = StyleSheet.create({
  cartao: { gap: Espacamento.medium },
  numeros: { flexDirection: 'row', gap: Espacamento.large },
  dado: { flex: 1, gap: Espacamento.xsmall },
  sequencia: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Espacamento.small },
  passo: { flexDirection: 'row', alignItems: 'center', gap: Espacamento.small },
  abasExportadas: { flexDirection: 'row', flexWrap: 'wrap', gap: Espacamento.small },
  centro: { textAlign: 'center' },
  link: { padding: Espacamento.small, borderWidth: 1, borderRadius: Raio.small },
  acoes: { gap: Espacamento.small },
});
