import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { OrderCard } from '@/components/dashboard/order-card';
import { FormularioPedido } from '@/components/dashboard/novo-pedido';
import { CartaoResumo, Grade, Pagina, useLarguraConteudo } from '@/components/dashboard/pagina';
import { Botao, Cartao, Chip, Icone, Texto } from '@/components/dashboard/ui';
import { Fonts } from '@/constants/theme';
import { Espacamento, Raio } from '@/constants/tokens';
import type { Motoboy } from '@/data/motoboys';
import {
  formatarHora,
  formatarReais,
  STATUS,
  type Pedido,
  type StatusPainel,
  type StatusPedido,
} from '@/data/pedidos';
import { usePerfil } from '@/data/perfil-context';
import { useCores } from '@/hooks/use-cores';
import { listarMotoboys } from '@/services/api-motoboys';
import { buscarConfigPagamento } from '@/services/api-pagamentos';
import {
  atualizarStatus,
  atualizarVerificacaoPedido,
  listarPedidosAtivos,
  listarPedidosEntregues,
  requisitar,
  vincularEntregadorPedido,
  type RevisaoCaixa,
} from '@/services/api-pedidos';
import { RevisaoDoCaixa } from '@/components/dashboard/revisao-caixa';

type Filtro = 'todos' | StatusPainel;

const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'novo', rotulo: 'Novos' },
  { id: 'em_preparo', rotulo: 'Preparando' },
  { id: 'pronto', rotulo: 'Prontos' },
  { id: 'saiu_para_entrega', rotulo: 'Em entrega' },
  { id: 'entregue', rotulo: 'Entregues' },
];

const TODOS_OS_CANAIS = 'Todos os canais';
const INTERVALO_ATUALIZACAO_MS = 10_000;
const CHAVE_CONFIRMACAO_AUTO = 'geroncio.confirmacao_automatica_pedidos.v1';

function lerConfirmacaoAutoSalva(): boolean {
  try {
    return globalThis.localStorage?.getItem(CHAVE_CONFIRMACAO_AUTO) === 'true';
  } catch {
    return false;
  }
}

export default function DashboardDePedidos() {
  const cores = useCores();
  const larguraConteudo = useLarguraConteudo();
  const { restaurante, atualizarRestaurante, podeEditarRestaurante } = usePerfil();

  // `null` enquanto a primeira carga não termina.
  const [ativos, setAtivos] = useState<Pedido[] | null>(null);
  const [entregues, setEntregues] = useState<Pedido[]>([]);
  const [motoboys, setMotoboys] = useState<Motoboy[]>([]);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [canal, setCanal] = useState<string | null>(null);
  const [menuCanais, setMenuCanais] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [busca, setBusca] = useState('');
  const [novoPedido, setNovoPedido] = useState(false);
  const [abertos, setAbertos] = useState<RevisaoCaixa[]>([]);
  const [revisao, setRevisao] = useState<RevisaoCaixa | null>(null);
  const [ocupados, setOcupados] = useState<number[]>([]);
  const [pagamentoOnline, setPagamentoOnline] = useState(false);
  const [confirmacaoAutomatica, setConfirmacaoAutomatica] = useState<boolean>(lerConfirmacaoAutoSalva);
  const confirmacaoAutoRef = useRef(confirmacaoAutomatica);
  confirmacaoAutoRef.current = confirmacaoAutomatica;

  const operacoes = useRef(new Set<number>());
  const consulta = useRef(0);

  // Sincroniza estado inicial com a preferência salva no restaurante, se existir
  useEffect(() => {
    const pref = restaurante?.configuracoes?.preferencias?.confirmacaoAutomaticaPedidos;
    if (typeof pref === 'boolean') {
      setConfirmacaoAutomatica(pref);
      try {
        globalThis.localStorage?.setItem(CHAVE_CONFIRMACAO_AUTO, String(pref));
      } catch {
        // Ignora
      }
    }
  }, [restaurante?.configuracoes?.preferencias?.confirmacaoAutomaticaPedidos]);

  // Só oferece link de pagamento quando o Stripe está configurado na api-pagamentos.
  // Confere de novo a cada atualização: a API pode subir (ou ganhar as chaves) com o painel aberto.
  useEffect(() => {
    let ativo = true;
    const atualizar = () => buscarConfigPagamento().then((config) => {
      if (ativo) setPagamentoOnline(config?.configurado ?? false);
    });
    atualizar();
    const intervalo = setInterval(atualizar, INTERVALO_ATUALIZACAO_MS);
    return () => { ativo = false; clearInterval(intervalo); };
  }, []);

  const carregar = useCallback(async () => {
    const versao = ++consulta.current;
    try {
      let [dados, dadosEntregues, verificacoes, listaEntregadores] = await Promise.all([
        listarPedidosAtivos(),
        listarPedidosEntregues().catch(() => [] as Pedido[]),
        requisitar<RevisaoCaixa[]>('/pedidos?status=em_verificacao'),
        listarMotoboys().catch(() => [] as Motoboy[]),
      ]);
      if (versao !== consulta.current) return;

      // Se a confirmação automática estiver ligada, confirma revisões abertas e aceita pedidos "novo" automaticamente
      if (confirmacaoAutoRef.current) {
        const novosParaAceitar = dados.filter(
          (p) => p.status === 'novo' && !operacoes.current.has(p.numero),
        );
        const verifParaConfirmar = verificacoes.filter(
          (v) => !operacoes.current.has(v.id),
        );

        if (novosParaAceitar.length > 0 || verifParaConfirmar.length > 0) {
          await Promise.all([
            ...novosParaAceitar.map((p) =>
              atualizarStatus(p.numero, 'em_preparo').catch(() => undefined),
            ),
            ...verifParaConfirmar.map((v) =>
              atualizarVerificacaoPedido(
                v.id,
                'confirmar',
                v.versaoVerificacao,
                v.itens.map((i) => ({ produtoId: i.produtoId, quantidade: i.quantidade })),
                true,
              ).catch(() => undefined),
            ),
          ]);
          [dados, verificacoes] = await Promise.all([
            listarPedidosAtivos(),
            requisitar<RevisaoCaixa[]>('/pedidos?status=em_verificacao'),
          ]);
          if (versao !== consulta.current) return;
        }
      }

      setAtivos(dados);
      setEntregues(dadosEntregues);
      setAbertos(verificacoes);
      setMotoboys(listaEntregadores);
      setAtualizadoEm(new Date());
      setErro(null);
    } catch (e) {
      if (versao === consulta.current) setErro((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carregar atualiza o estado somente após a resposta HTTP.
    carregar();
    const intervalo = setInterval(carregar, INTERVALO_ATUALIZACAO_MS);
    return () => { clearInterval(intervalo); consulta.current += 1; };
  }, [carregar]);

  const alternarConfirmacaoAutomatica = async () => {
    const proximoValor = !confirmacaoAutomatica;
    setConfirmacaoAutomatica(proximoValor);
    confirmacaoAutoRef.current = proximoValor;
    try {
      globalThis.localStorage?.setItem(CHAVE_CONFIRMACAO_AUTO, String(proximoValor));
    } catch {
      // Ignora
    }
    if (podeEditarRestaurante && restaurante) {
      atualizarRestaurante({
        configuracoes: {
          preferencias: {
            ...restaurante.configuracoes.preferencias,
            confirmacaoAutomaticaPedidos: proximoValor,
          },
        },
      }).catch(() => undefined);
    }
    if (proximoValor) {
      await carregar();
    }
  };

  const fila = ativos ?? [];
  const listaAtual = filtro === 'entregue' ? entregues : fila;
  const canais = [...new Set(listaAtual.map((p) => p.canal))].sort();
  const contar = (status: StatusPainel) =>
    status === 'entregue'
      ? entregues.length
      : fila.filter((p) => p.status === status).length;
  const totalAtivo = fila.reduce((soma, p) => soma + p.total, 0);
  const totalEntregues = entregues.reduce((soma, p) => soma + p.total, 0);

  const termo = busca.trim().toLowerCase();
  const visiveis = listaAtual.filter(
    (p) =>
      (filtro === 'todos' || filtro === 'entregue' || p.status === filtro) &&
      (!canal || p.canal === canal) &&
      (!termo || p.cliente.toLowerCase().includes(termo) || String(p.numero).includes(termo)),
  );

  const alterar = async (pedido: Pedido, status: StatusPedido) => {
    if (operacoes.current.has(pedido.numero)) return;
    operacoes.current.add(pedido.numero); setOcupados([...operacoes.current]);
    try {
      await atualizarStatus(pedido.numero, status);
      await carregar();
    } catch (e) {
      setErro(`Pedido #${pedido.numero}: ${(e as Error).message}`);
    } finally {
      operacoes.current.delete(pedido.numero); setOcupados([...operacoes.current]);
    }
  };

  const vincularEntregador = async (pedido: Pedido, entregadorId: number) => {
    if (operacoes.current.has(pedido.numero)) return;
    operacoes.current.add(pedido.numero); setOcupados([...operacoes.current]);
    try {
      await vincularEntregadorPedido(pedido.numero, entregadorId);
      await carregar();
    } catch (e) {
      setErro(`Pedido #${pedido.numero}: ${(e as Error).message}`);
    } finally {
      operacoes.current.delete(pedido.numero); setOcupados([...operacoes.current]);
    }
  };

  const colunasPedidos = larguraConteudo >= 1000 ? 3 : larguraConteudo >= 640 ? 2 : 1;
  const colunasResumo = larguraConteudo >= 1100 ? 6 : larguraConteudo >= 640 ? 3 : 1;

  const resumo = [
    {
      rotulo: 'Em andamento',
      valor: `${fila.length} ${fila.length === 1 ? 'pedido' : 'pedidos'}`,
      detalhe: `${formatarReais(totalAtivo)} em pedidos ativos`,
    },
    { rotulo: 'Novos', valor: contar('novo'), detalhe: 'Aguardando aceite' },
    { rotulo: 'Preparando', valor: contar('em_preparo'), detalhe: 'Em produção na cozinha' },
    { rotulo: 'Prontos', valor: contar('pronto'), detalhe: 'Aguardando saída ou retirada' },
    { rotulo: 'Em entrega', valor: contar('saiu_para_entrega'), detalhe: 'Aguardando confirmação de entrega' },
    {
      rotulo: 'Entregues',
      valor: contar('entregue'),
      detalhe: `${formatarReais(totalEntregues)} entregues`,
    },
  ];

  const controle = [styles.controle, { borderColor: cores.borda, backgroundColor: cores.superficie }];

  return (
    <Pagina
      titulo="Dashboard de pedidos"
      subtitulo="Acompanhe a cozinha e as entregas, sem trocar de aplicativo."
      acao={
        <View style={styles.acoesTopo}>
          <Chip
            rotulo={
              confirmacaoAutomatica
                ? 'Confirmação automática: Ligada'
                : 'Confirmação automática: Desligada'
            }
            ativo={confirmacaoAutomatica}
            onPress={alternarConfirmacaoAutomatica}
          />
          <Botao rotulo="Novo pedido" icone="mais" variante="primario" onPress={() => setNovoPedido(true)} />
        </View>
      }>
      {novoPedido && (
        <FormularioPedido
          confirmacaoAutomatica={confirmacaoAutomatica}
          onFechar={() => setNovoPedido(false)}
          onConcluir={(pedido) => {
            if (pedido.status === 'em_verificacao') setRevisao(pedido);
            setNovoPedido(false); setFiltro('todos'); setCanal(null); setBusca('');
            carregar();
          }}
        />
      )}
      {revisao && <RevisaoDoCaixa key={`${revisao.id}-${revisao.versaoVerificacao}`} pedido={revisao} atualizar={setRevisao}
        fechar={() => { setRevisao(null); carregar(); }} />}
      {abertos.length > 0 && <View>
        <Texto peso={600}>Abertos · Em verificação ({abertos.length})</Texto>
        {abertos.map(p => <Botao key={p.id} rotulo={`Retomar #${p.id} · ${p.cliente?.nomeCliente ?? 'Balcão'} · Estoque reservado`}
          onPress={() => { setNovoPedido(false); setRevisao(p); }} />)}
      </View>}
      <Grade colunas={colunasResumo}>
        {resumo.map((item) => (
          <CartaoResumo key={item.rotulo} {...item} />
        ))}
      </Grade>

      <View style={styles.filaCabecalho}>
        <Texto accessibilityRole="header" tamanho={18} peso={500}>
          Fila de pedidos
        </Texto>
        <Texto tamanho={13} cor="textoSecundario">
          {atualizadoEm ? `Atualizado às ${formatarHora(atualizadoEm)}` : 'Carregando…'}
        </Texto>
        <Botao rotulo="Atualizar" icone="sincronizar" onPress={carregar} />
      </View>

      <View style={styles.barra}>
        <View style={styles.filtros}>
          {FILTROS.map(({ id, rotulo }) => (
            <Chip
              key={id}
              rotulo={`${rotulo} · ${id === 'todos' ? fila.length : contar(id)}`}
              ativo={filtro === id}
              onPress={() => setFiltro(id)}
            />
          ))}
        </View>

        <View style={styles.controles}>
          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: menuCanais }}
              onPress={() => setMenuCanais((aberto) => !aberto)}
              style={controle}>
              <Icone nome="seta" />
              <Texto peso={500}>{canal ?? TODOS_OS_CANAIS}</Texto>
            </Pressable>
            {menuCanais && (
              <View
                style={[
                  styles.menu,
                  { borderColor: cores.borda, backgroundColor: cores.superficie },
                ]}>
                {[null, ...canais].map((opcao) => (
                  <Pressable
                    key={opcao ?? TODOS_OS_CANAIS}
                    accessibilityRole="button"
                    onPress={() => {
                      setCanal(opcao);
                      setMenuCanais(false);
                    }}
                    style={[styles.opcao, opcao === canal && { backgroundColor: cores.fundo2 }]}>
                    <Texto peso={500}>{opcao ?? TODOS_OS_CANAIS}</Texto>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {buscando ? (
            <View style={controle}>
              <Icone nome="busca" />
              <TextInput
                autoFocus
                value={busca}
                onChangeText={setBusca}
                onBlur={() => !busca && setBuscando(false)}
                placeholder="Cliente ou nº do pedido"
                placeholderTextColor={cores.textoSecundario}
                accessibilityLabel="Buscar pedido"
                style={[styles.campoBusca, { color: cores.textoPrincipal }]}
              />
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setBuscando(true)}
              style={controle}>
              <Icone nome="busca" />
              <Texto peso={500}>Buscar pedido</Texto>
            </Pressable>
          )}
        </View>
      </View>

      {erro && (
        <Cartao style={{ borderColor: cores.feedbackErro }}>
          <Texto accessibilityRole="alert">{erro}</Texto>
        </Cartao>
      )}

      {visiveis.length > 0 ? (
        <Grade colunas={colunasPedidos}>
          {visiveis.map((pedido) => {
            const proximoStatus = STATUS[pedido.status].proximo;
            const ehEntregue = pedido.status === 'entregue';
            return (
              <OrderCard
                key={pedido.numero}
                pedido={pedido}
                onAvancar={proximoStatus ? () => alterar(pedido, proximoStatus) : undefined}
                onCancelar={!ehEntregue ? () => alterar(pedido, 'cancelado') : undefined}
                ocupado={ocupados.includes(pedido.numero)}
                pagamentoOnline={pagamentoOnline}
                motoboys={motoboys}
                onVincularEntregador={
                  !ehEntregue ? (entregadorId) => vincularEntregador(pedido, entregadorId) : undefined
                }
              />
            );
          })}
        </Grade>
      ) : (
        <Cartao style={styles.vazio}>
          <Texto cor="textoSecundario">
            {ativos === null && !erro ? 'Carregando pedidos…' : 'Nenhum pedido encontrado.'}
          </Texto>
        </Cartao>
      )}
    </Pagina>
  );
}

const styles = StyleSheet.create({
  acoesTopo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Espacamento.small,
  },
  filaCabecalho: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Espacamento.small,
    marginTop: Espacamento.small,
  },
  barra: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Espacamento.medium,
    // Mantém o menu de canais acima dos cartões.
    zIndex: 1,
  },
  filtros: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Espacamento.small,
  },
  controles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Espacamento.large,
  },
  controle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Espacamento.small,
    height: 44,
    paddingHorizontal: Espacamento.medium,
    borderWidth: 1,
    borderRadius: Raio.small,
  },
  menu: {
    position: 'absolute',
    top: 48,
    left: 0,
    minWidth: '100%',
    padding: Espacamento.xsmall,
    borderWidth: 1,
    borderRadius: Raio.small,
  },
  opcao: {
    paddingVertical: Espacamento.small,
    paddingHorizontal: Espacamento.small,
    borderRadius: Raio.small / 2,
  },
  campoBusca: {
    width: 180,
    fontFamily: Fonts?.sans,
    fontSize: 14,
    outlineWidth: 0,
  },
  vazio: {
    alignItems: 'center',
    paddingVertical: Espacamento.xlarge,
  },
});
