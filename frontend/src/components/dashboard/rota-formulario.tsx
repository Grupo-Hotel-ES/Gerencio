import { StyleSheet, View } from 'react-native';

import { Cartao, Chip, Icone, Texto } from '@/components/dashboard/ui';
import { Espacamento } from '@/constants/tokens';
import type { Motoboy } from '@/data/motoboys';
import { MEIOS_TRANSPORTE, type MeioTransporte } from '@/data/rotas';

type Props = {
  transporte: MeioTransporte;
  onTransporte: (meio: MeioTransporte) => void;
  motoboys?: Motoboy[];
  entregadorId?: number | null;
  onEntregador?: (id: number | null) => void;
  desabilitado?: boolean;
};

/** Meio de transporte e seleção do motoboy responsável pela rota. */
export function RotaFormulario({
  transporte,
  onTransporte,
  motoboys = [],
  entregadorId = null,
  onEntregador,
  desabilitado = false,
}: Props) {
  const entregadoresAtivos = motoboys.filter((m) => m.status !== 'inativo');

  return (
    <Cartao style={styles.cartao}>
      <View style={styles.campo}>
        <View style={styles.titulo}>
          <Icone nome="motoboy" />
          <Texto peso={600}>Meio de transporte</Texto>
        </View>
        <View style={styles.chips}>
          {MEIOS_TRANSPORTE.map(({ id, rotulo }) => (
            <Chip
              key={id}
              rotulo={rotulo}
              ativo={transporte === id}
              onPress={desabilitado ? undefined : () => onTransporte(id)}
            />
          ))}
        </View>
      </View>
      {onEntregador && (
        <View style={styles.campo}>
          <View style={styles.titulo}>
            <Icone nome="motoboy" />
            <Texto peso={600}>Entregador em visualização</Texto>
          </View>
          <View style={styles.chips}>
            <Chip
              rotulo="Sem entregador"
              ativo={entregadorId === null}
              onPress={desabilitado ? undefined : () => onEntregador(null)}
            />
            {entregadoresAtivos.map((m) => (
              <Chip
                key={m.id}
                rotulo={m.status === 'em_entrega' ? `${m.nome} (em rota)` : m.nome}
                ativo={entregadorId === m.id}
                onPress={desabilitado ? undefined : () => onEntregador(m.id)}
              />
            ))}
          </View>
        </View>
      )}
    </Cartao>
  );
}

const styles = StyleSheet.create({
  cartao: { flexDirection: 'row', flexWrap: 'wrap', gap: Espacamento.large },
  campo: { flex: 1, minWidth: 240, gap: Espacamento.small },
  titulo: { flexDirection: 'row', alignItems: 'center', gap: Espacamento.small },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Espacamento.small },
});
