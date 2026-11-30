import { Redirect, useLocalSearchParams } from 'expo-router';

/** Redireciona a rota legada `/ganhos` para a aba de Ganhos e repasses dentro de `/motoboys`. */
export default function RedirecionarGanhos() {
  const params = useLocalSearchParams<{ motoboyId?: string }>();
  const query = new URLSearchParams({ aba: 'ganhos' });
  if (params.motoboyId) {
    query.set('motoboyId', String(params.motoboyId));
  }
  return <Redirect href={`/motoboys?${query.toString()}` as any} />;
}
