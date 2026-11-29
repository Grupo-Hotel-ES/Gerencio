import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { MapaOsm } from '@/components/dashboard/mapa-osm';
import type { OrigemMapa } from '@/components/dashboard/mapa-osm/html';
import { Cartao, Chip, Texto } from '@/components/dashboard/ui';
import { Espacamento, Raio } from '@/constants/tokens';
import { type Parada, type RotaCalculada } from '@/data/rotas';
import { useCores } from '@/hooks/use-cores';

/** Mapa do OpenStreetMap centralizado no restaurante ou com o traçado da rota calculada. */
export function RotaMapa({
  rota,
  paradas,
  calculando,
  altura = 360,
  origemRestaurante,
}: {
  rota: RotaCalculada | null;
  paradas: Parada[];
  calculando: boolean;
  altura?: number;
  origemRestaurante?: OrigemMapa | null;
}) {
  const cores = useCores();

  const rotuloChip = calculando
    ? 'Calculando…'
    : rota
      ? rota.metodoCalculo === 'rota_viaria'
        ? 'Rota pelas vias'
        : 'Estimativa em linha reta'
      : 'Centralizado no restaurante';

  return (
    <Cartao style={styles.cartao}>
      <View style={styles.linha}>
        <Texto tamanho={18} peso={500}>Visualização da rota</Texto>
        <Chip rotulo={rotuloChip} />
      </View>

      {calculando ? (
        <View style={[styles.vazio, { height: altura, backgroundColor: cores.fundo, borderColor: cores.borda }]}>
          <ActivityIndicator color={cores.textoPrincipal} />
          <Texto cor="textoSecundario" style={styles.centro}>
            Localizando os endereços e calculando a rota…
          </Texto>
        </View>
      ) : (
        <>
          <MapaOsm
            rota={rota}
            origemRestaurante={origemRestaurante}
            altura={altura}
            cores={{
              rota: cores.statusNovo,
              selo: cores.brand,
              textoSelo: cores.textOnBrand,
              partida: cores.textoPrincipal,
              textoPartida: cores.superficie,
            }}
          />
          {!rota && (
            <Texto tamanho={13} cor="textoSecundario">
              {paradas.length > 0
                ? 'Mapa centralizado no restaurante. Clique em "Visualizar rota no mapa" ou "Otimizar e distribuir" para traçar o percurso.'
                : 'Mapa centralizado no restaurante. Adicione pedidos prontos para formar uma rota.'}
            </Texto>
          )}
        </>
      )}
    </Cartao>
  );
}

const styles = StyleSheet.create({
  cartao: { gap: Espacamento.medium },
  linha: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Espacamento.small },
  vazio: { alignItems: 'center', justifyContent: 'center', gap: Espacamento.medium, padding: Espacamento.large, borderWidth: 1, borderRadius: Raio.small },
  centro: { textAlign: 'center' },
});
