import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { OrigemMapa } from '@/components/dashboard/mapa-osm/html';
import { Pagina, useLarguraConteudo } from '@/components/dashboard/pagina';
import { RotaFormulario } from '@/components/dashboard/rota-formulario';
import { RotaMapa } from '@/components/dashboard/rota-mapa';
import { RotaParadas } from '@/components/dashboard/rota-paradas';
import { RotaResumo } from '@/components/dashboard/rota-resumo';
import { Botao, Cartao, Chip, Texto } from '@/components/dashboard/ui';
import { Espacamento } from '@/constants/tokens';
import type { Motoboy } from '@/data/motoboys';
import { formatarHora } from '@/data/pedidos';
import {
  formatarDistancia,
  MAXIMO_PARADAS,
  type MeioTransporte,
  type Parada,
  type PontoPartida,
  type RotaCalculada,
} from '@/data/rotas';
import { useCores } from '@/hooks/use-cores';
import { usePerfil } from '@/data/perfil-context';
import { listarMotoboys } from '@/services/api-motoboys';
import {
  calcularRota,
  exportarRota,
  listarPedidosParaRota,
  otimizarRota,
  type ResultadoExportacaoRota,
  type RotaDistribuidaMotoboy,
} from '@/services/api-rotas';

const INTERVALO_ATUALIZACAO_MS = 5_000;

export default function PlanejarRota() {
  const cores = useCores();
  const largura = useLarguraConteudo();
  const duasColunas = largura >= 800;

  const [transporte, setTransporte] = useState<MeioTransporte>('moto');
  const [motoboys, setMotoboys] = useState<Motoboy[]>([]);
  const [entregadorId, setEntregadorId] = useState<number | null>(null);
  const { restaurante } = usePerfil();
  // Pedidos prontos (fonte das paradas) e os que estão na rota, em ordem
  const [prontos, setProntos] = useState<Parada[] | null>(null);
  const [paradas, setParadas] = useState<Parada[]>([]);
  // A rota calculada vale para a sequência em que foi feita (chave)
  const [rota, setRota] = useState<{ chave: string; dados: RotaCalculada } | null>(null);
  // Rotas distribuídas entre os motoboys disponíveis
  const [distribuicao, setDistribuicao] = useState<RotaDistribuidaMotoboy[]>([]);
  const [distanciaTotalDistribuida, setDistanciaTotalDistribuida] = useState<number | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [exportada, setExportada] = useState<ResultadoExportacaoRota | null>(null);
  const [exportadasLista, setExportadasLista] = useState<ResultadoExportacaoRota[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  // Coordenadas do restaurante para centralizar o mapa antes mesmo de formar uma rota
  const [coordRestaurante, setCoordRestaurante] = useState<{ latitude: number; longitude: number } | null>(null);

  const motoboyInicializado = useRef(false);
  const entregadorIdRef = useRef<number | null>(null);
  entregadorIdRef.current = entregadorId;

  // Assinatura do último conjunto de pedidos prontos + motoboys disponíveis já calculado automaticamente
  const assinaturaAutoCalculoRef = useRef<string>('');
  const ultimaCarga = useRef(0);
  const operacaoEmCurso = useRef(false);

  // Geocodifica o endereço do restaurante caso ele ainda não tenha latitude/longitude salvas no banco
  useEffect(() => {
    if (!restaurante) return;
    if (restaurante.latitude !== null && restaurante.longitude !== null) {
      setCoordRestaurante({ latitude: restaurante.latitude, longitude: restaurante.longitude });
      return;
    }
    const consulta = [restaurante.logradouro, restaurante.numero, restaurante.cidade, restaurante.uf, 'Brasil']
      .filter(Boolean)
      .join(', ');
    if (!consulta.trim()) return;
    let ativo = true;
    fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(consulta)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => {
        if (!ativo || !Array.isArray(dados) || !dados[0]) return;
        const lat = Number(dados[0].lat);
        const lon = Number(dados[0].lon);
        if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
          setCoordRestaurante({ latitude: lat, longitude: lon });
        }
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [restaurante]);

  const aplicarRotaDeMotoboy = useCallback(
    (
      item: RotaDistribuidaMotoboy,
      catalogoParadas: Parada[],
      meioTransporte: MeioTransporte,
    ) => {
      const mapa = new Map(catalogoParadas.map((p) => [p.id, p]));
      const paradasDoMotoboy = item.pedidoIds
        .map((id) => mapa.get(id))
        .filter((p): p is Parada => Boolean(p));

      setEntregadorId(item.entregador.id);
      setParadas(paradasDoMotoboy);
      const chaveMotoboy = `${meioTransporte}|${item.pedidoIds.join(',')}`;
      setRota({ chave: chaveMotoboy, dados: item });
    },
    [],
  );

  const recalcularAutomaticamente = useCallback(
    async (
      paradasProntas: Parada[],
      meioTransporte: MeioTransporte,
      aindaAtivo: () => boolean,
    ) => {
      const baseParadas = paradasProntas.slice(0, MAXIMO_PARADAS);
      const idsParaDistribuir = baseParadas.map((p) => p.id);
      if (idsParaDistribuir.length === 0) {
        setDistribuicao([]);
        setDistanciaTotalDistribuida(null);
        setParadas([]);
        setRota(null);
        return;
      }

      if (operacaoEmCurso.current) return;
      operacaoEmCurso.current = true;
      setCalculando(true);
      setErro(null);

      try {
        const dados = await otimizarRota({
          pedidoIds: idsParaDistribuir,
          transporte: meioTransporte,
        });
        if (!aindaAtivo()) return;

        setDistribuicao(dados.distribuicao ?? []);
        setDistanciaTotalDistribuida(dados.distanciaTotalDistribuidaKm ?? dados.distanciaKm);

        if (dados.distribuicao && dados.distribuicao.length > 0) {
          // Mantém o entregador que estava em visualização (se ele continuar na distribuição) ou seleciona o primeiro
          const mantido =
            dados.distribuicao.find((d) => d.entregador.id === entregadorIdRef.current) ??
            dados.distribuicao[0]!;
          aplicarRotaDeMotoboy(mantido, baseParadas, meioTransporte);
        } else {
          const mapaParadas = new Map(baseParadas.map((p) => [p.id, p]));
          const paradasOtimizadas = dados.pedidoIds
            .map((id) => mapaParadas.get(id))
            .filter((p): p is Parada => Boolean(p));
          setParadas(paradasOtimizadas);
          const novaChave = `${meioTransporte}|${dados.pedidoIds.join(',')}`;
          setRota({ chave: novaChave, dados });
        }
      } catch (e) {
        if (aindaAtivo()) {
          setErro((e as Error).message);
        }
      } finally {
        operacaoEmCurso.current = false;
        if (aindaAtivo()) {
          setCalculando(false);
        }
      }
    },
    [aplicarRotaDeMotoboy],
  );

  const carregarPedidos = useCallback(
    async (aindaAtivo: () => boolean = () => true, forcarRecalculo = false) => {
      const carga = ++ultimaCarga.current;
      try {
        const [dados, listaMotoboys] = await Promise.all([
          listarPedidosParaRota(),
          listarMotoboys().catch(() => [] as Motoboy[]),
        ]);
        if (!aindaAtivo() || carga !== ultimaCarga.current) return;

        setProntos(dados);
        setMotoboys(listaMotoboys);
        setAtualizadoEm(new Date());

        if (!motoboyInicializado.current && listaMotoboys.length > 0) {
          const disponivel = listaMotoboys.find((m) => m.status === 'disponivel');
          if (disponivel) setEntregadorId(disponivel.id);
          motoboyInicializado.current = true;
        }

        const idsProntos = dados
          .slice(0, MAXIMO_PARADAS)
          .map((p) => p.id)
          .sort((a, b) => a - b)
          .join(',');
        const idsDisponiveis = listaMotoboys
          .filter((m) => m.status === 'disponivel')
          .map((m) => m.id)
          .sort((a, b) => a - b)
          .join(',');
        const novaAssinatura = `${transporte}|${idsProntos}|${idsDisponiveis}`;

        // Sempre que chegar um novo pedido pronto, sair um pedido ou mudar a disponibilidade dos motoboys,
        // recalcula e redistribui as rotas automaticamente!
        if (forcarRecalculo || assinaturaAutoCalculoRef.current !== novaAssinatura) {
          assinaturaAutoCalculoRef.current = novaAssinatura;
          await recalcularAutomaticamente(dados, transporte, aindaAtivo);
        }
      } catch (e) {
        if (!aindaAtivo() || carga !== ultimaCarga.current) return;
        setErro((e as Error).message);
        setProntos((atuais) => atuais ?? []);
      }
    },
    [recalcularAutomaticamente, transporte],
  );

  useEffect(() => {
    let ativo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carregarPedidos atualiza o estado somente após a resposta HTTP.
    carregarPedidos(() => ativo);
    const intervalo = setInterval(() => carregarPedidos(() => ativo), INTERVALO_ATUALIZACAO_MS);
    return () => {
      ativo = false;
      clearInterval(intervalo);
    };
  }, [carregarPedidos]);

  const enderecoRestaurante = restaurante
    ? [[restaurante.logradouro, restaurante.numero].filter(Boolean).join(', '), restaurante.cidade]
        .filter(Boolean)
        .join(' • ')
    : '';

  const partida: PontoPartida | null = restaurante
    ? {
        nome: restaurante.nome,
        endereco: enderecoRestaurante,
      }
    : null;

  const origemRestaurante: OrigemMapa | null = restaurante
    ? {
        nome: restaurante.nome,
        endereco: enderecoRestaurante,
        latitude: coordRestaurante?.latitude ?? restaurante.latitude ?? -23.1995,
        longitude: coordRestaurante?.longitude ?? restaurante.longitude ?? -45.8805,
      }
    : null;

  const disponiveis = (prontos ?? []).filter((p) => !paradas.some((r) => r.id === p.id));
  const pedidoIds = paradas.map((p) => p.id);
  const chave = `${transporte}|${pedidoIds.join(',')}`;
  const rotaAtual = rota?.chave === chave ? rota.dados : null;
  const ocupado = calculando || exportando;

  const selecionarEntregador = (novoId: number | null) => {
    setEntregadorId(novoId);
    if (novoId !== null && distribuicao.length > 0) {
      const rotaDoEntregador = distribuicao.find((d) => d.entregador.id === novoId);
      if (rotaDoEntregador) {
        aplicarRotaDeMotoboy(rotaDoEntregador, prontos ?? paradas, transporte);
      }
    }
  };

  const visualizar = async () => {
    if (operacaoEmCurso.current || pedidoIds.length === 0) return;
    operacaoEmCurso.current = true;
    setCalculando(true);
    setErro(null);
    try {
      const dados = await calcularRota({ pedidoIds, transporte });
      setRota({ chave, dados });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      operacaoEmCurso.current = false;
      setCalculando(false);
    }
  };

  const otimizar = async () => {
    setExportada(null);
    setExportadasLista([]);
    await carregarPedidos(() => true, true);
  };

  const exportar = async () => {
    if (operacaoEmCurso.current || pedidoIds.length === 0) return;
    operacaoEmCurso.current = true;
    setExportando(true);
    setErro(null);
    try {
      const resultado = await exportarRota({ pedidoIds, transporte, entregadorId });
      setExportada(resultado);
      setExportadasLista([resultado]);

      // Remove da lista de rotas distribuídas o entregador que acabou de sair
      const restantes = distribuicao.filter((d) => d.entregador.id !== entregadorId);
      setDistribuicao(restantes);
      if (restantes.length === 0) {
        setDistanciaTotalDistribuida(null);
      }
      await carregarPedidos();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      operacaoEmCurso.current = false;
      setExportando(false);
    }
  };

  const exportarTodas = async () => {
    if (operacaoEmCurso.current || distribuicao.length === 0) return;
    operacaoEmCurso.current = true;
    setExportando(true);
    setErro(null);
    try {
      const resultados: ResultadoExportacaoRota[] = [];
      for (const item of distribuicao) {
        const res = await exportarRota({
          pedidoIds: item.pedidoIds,
          transporte,
          entregadorId: item.entregador.id,
        });
        resultados.push(res);
      }
      setExportadasLista(resultados);
      setExportada(resultados[0] ?? null);
      setDistribuicao([]);
      setDistanciaTotalDistribuida(null);
      await carregarPedidos();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      operacaoEmCurso.current = false;
      setExportando(false);
    }
  };

  const fecharExportacao = () => {
    setExportada(null);
    setExportadasLista([]);
    if (distribuicao.length > 0) {
      aplicarRotaDeMotoboy(distribuicao[0]!, prontos ?? [], transporte);
    }
  };

  return (
    <Pagina
      titulo="Planejar rota"
      subtitulo="As rotas são calculadas e distribuídas automaticamente conforme novos pedidos ficam prontos na cozinha."
      acao={
        <View style={styles.acaoTopo}>
          <Texto tamanho={13} cor="textoSecundario">
            {atualizadoEm ? `Atualizado às ${formatarHora(atualizadoEm)}` : 'Verificando pedidos prontos…'}
          </Texto>
          <Botao
            rotulo={calculando ? 'Recalculando…' : 'Atualizar e recalcular'}
            icone="sincronizar"
            disabled={ocupado}
            onPress={otimizar}
          />
        </View>
      }>
      <RotaFormulario
        transporte={transporte}
        onTransporte={setTransporte}
        motoboys={motoboys}
        entregadorId={entregadorId}
        onEntregador={selecionarEntregador}
        desabilitado={ocupado}
      />

      {distribuicao.length > 0 && (
        <Cartao style={styles.cartaoDistribuicao}>
          <View style={styles.cabecalhoDistribuicao}>
            <View style={styles.flex}>
              <Texto tamanho={16} peso={600}>
                Distribuição otimizada entre {distribuicao.length}{' '}
                {distribuicao.length === 1 ? 'entregador disponível' : 'entregadores disponíveis'}
              </Texto>
              {distanciaTotalDistribuida !== null && (
                <Texto tamanho={13} cor="textoSecundario">
                  Distância total somada: {formatarDistancia(distanciaTotalDistribuida)}
                </Texto>
              )}
            </View>
            {distribuicao.length > 1 && (
              <Botao
                rotulo={
                  exportando
                    ? 'Exportando todas…'
                    : `Exportar todas as rotas (${distribuicao.length})`
                }
                icone="setaDireita"
                variante="primario"
                disabled={ocupado}
                onPress={exportarTodas}
              />
            )}
          </View>
          <Texto tamanho={13} cor="textoSecundario">
            Clique em cada entregador abaixo para alternar e ver a rota dele no mapa, ou clique em &quot;Exportar todas as rotas&quot; para despachar todos de uma vez:
          </Texto>
          <View style={styles.chipsDistribuicao}>
            {distribuicao.map((item) => (
              <Chip
                key={item.entregador.id}
                rotulo={`${item.entregador.nome} • ${item.pedidoIds.length} ${
                  item.pedidoIds.length === 1 ? 'entrega' : 'entregas'
                } (${item.pedidoIds.map((id) => '#' + id).join(', ')}) • ${formatarDistancia(
                  item.distanciaKm,
                )}`}
                ativo={entregadorId === item.entregador.id}
                onPress={
                  ocupado
                    ? undefined
                    : () => {
                        setExportada(null);
                        setExportadasLista([]);
                        aplicarRotaDeMotoboy(item, prontos ?? paradas, transporte);
                      }
                }
              />
            ))}
          </View>
        </Cartao>
      )}

      {erro && (
        <Cartao style={[styles.erro, { borderColor: cores.feedbackErro }]}>
          <Texto accessibilityRole="alert" style={styles.flex}>{erro}</Texto>
          <Botao rotulo="Fechar" onPress={() => setErro(null)} />
        </Cartao>
      )}

      <View style={[styles.colunas, duasColunas && styles.colunasLado]}>
        <View style={duasColunas ? styles.esquerda : styles.coluna}>
          <RotaParadas
            partida={partida}
            paradas={paradas}
            disponiveis={disponiveis}
            onParadas={setParadas}
            onVisualizar={visualizar}
            onOtimizar={otimizar}
            carregando={prontos === null}
            ocupado={ocupado}
          />
        </View>
        <View style={duasColunas ? styles.direita : styles.coluna}>
          <RotaMapa
            rota={rotaAtual}
            paradas={paradas}
            calculando={calculando}
            altura={duasColunas ? 460 : 340}
            origemRestaurante={origemRestaurante}
          />
          <RotaResumo
            partida={partida}
            paradas={paradas}
            rota={rotaAtual}
            onExportar={exportar}
            onExportarTodas={exportarTodas}
            totalRotasDistribuidas={distribuicao.length}
            exportando={exportando}
            calculando={calculando}
            exportada={exportada}
            exportadas={exportadasLista}
            onFecharExportacao={fecharExportacao}
          />
        </View>
      </View>
    </Pagina>
  );
}

const styles = StyleSheet.create({
  acaoTopo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Espacamento.small,
  },
  colunas: { gap: Espacamento.large },
  colunasLado: { flexDirection: 'row', alignItems: 'flex-start' },
  esquerda: { width: 380, gap: Espacamento.large },
  direita: { flex: 1, gap: Espacamento.large },
  coluna: { gap: Espacamento.large },
  erro: { flexDirection: 'row', alignItems: 'center', gap: Espacamento.medium },
  flex: { flex: 1, gap: 2 },
  cartaoDistribuicao: { gap: Espacamento.small },
  cabecalhoDistribuicao: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Espacamento.small,
  },
  chipsDistribuicao: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Espacamento.small,
  },
});
