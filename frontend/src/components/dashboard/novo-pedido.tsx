import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Campo } from './formularios';
import { Botao, Cartao, Chip, Etiqueta, Texto } from './ui';
import { Espacamento, Raio } from '@/constants/tokens';
import { descreverCliente, type Cliente } from '@/data/clientes';
import { formatarReais } from '@/data/pedidos';
import { useCores } from '@/hooks/use-cores';
import { buscarClientesSemelhantes, listarClientes } from '@/services/api-clientes';
import { cotarFrete, atualizarVerificacaoPedido, iniciarVerificacaoPedido, type CotacaoFrete, type NovoPedido, type RevisaoCaixa } from '@/services/api-pedidos';
import { listarProdutos, type Produto } from '@/services/api-produtos';

type CampoCliente = 'nome' | 'endereco';

/** Aviso de cliente já cadastrado com o nome ou o endereço digitado. */
type Sugestao = { campo: CampoCliente; clientes: Cliente[] };

const mesmoTexto = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function FormularioPedido({
  onConcluir,
  onFechar,
  confirmacaoAutomatica = false,
}: {
  onConcluir: (pedido: RevisaoCaixa) => void;
  onFechar: () => void;
  confirmacaoAutomatica?: boolean;
}) {
  const cores = useCores();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [clientesSalvos, setClientesSalvos] = useState<Cliente[]>([]);
  const [mostrarListaClientes, setMostrarListaClientes] = useState(false);
  const [quantidades, setQuantidades] = useState<Record<number, number>>({});
  // Cliente: escolhido na lista/sugestão (clienteId) ou cadastrado junto com o pedido
  const [nomeCliente, setNomeCliente] = useState('');
  const [enderecoCliente, setEnderecoCliente] = useState('');
  const [telefone, setTelefone] = useState('');
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [sugestao, setSugestao] = useState<Sugestao | null>(null);
  // Clientes que a pessoa já disse que não são o deste pedido: o aviso não volta para eles
  const recusados = useRef(new Set<number>());
  const [canal, setCanal] = useState<NovoPedido['app']>('balcao');
  const [pagamento, setPagamento] = useState('dinheiro');
  const [retirada, setRetirada] = useState(true);
  const [cep, setCep] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  // A cotação vale para o endereço e o CEP em que foi feita (chave)
  const [frete, setFrete] = useState<{ chave: string; cotacao: CotacaoFrete } | null>(null);
  const [cotando, setCotando] = useState(false);
  const [erroFrete, setErroFrete] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const enviando = useRef(false);
  const chave = useRef<string | null>(null);

  useEffect(() => {
    let ativo = true;
    Promise.all([
      listarProdutos(),
      listarClientes().catch(() => [] as Cliente[]),
    ])
      .then(([dadosProdutos, dadosClientes]) => {
        if (!ativo) return;
        setProdutos(dadosProdutos);
        // Ordena priorizando clientes que já fizeram mais pedidos
        const ordenados = [...dadosClientes].sort((a, b) => b.pedidos - a.pedidos || a.nome.localeCompare(b.nome));
        setClientesSalvos(ordenados);
      })
      .catch((e: Error) => { if (ativo) setErro(e.message); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, []);

  const itens = produtos.filter((p) => quantidades[p.id] > 0).map((p) => ({ produtoId: p.id, quantidade: quantidades[p.id] }));
  const subtotal = produtos.reduce((soma, p) => soma + p.preco * (quantidades[p.id] ?? 0), 0);
  const endereco = enderecoCliente;
  const chaveFrete = `${endereco.trim()}|${cep.trim()}`;
  const cotacao = !retirada && frete?.chave === chaveFrete ? frete.cotacao : null;
  const taxaEntrega = cotacao?.taxaEntrega ?? 0;
  const total = subtotal + taxaEntrega;

  // Sugestões em tempo real enquanto digita nome, endereço ou telefone
  const termoBuscaCliente = (nomeCliente.trim() || telefone.trim() || enderecoCliente.trim()).toLowerCase();
  const clientesCorrespondentes = clienteId === null && termoBuscaCliente.length >= 2
    ? clientesSalvos
        .filter(
          (c) =>
            c.nome.toLowerCase().includes(termoBuscaCliente) ||
            c.endereco.toLowerCase().includes(termoBuscaCliente) ||
            (c.telefone && c.telefone.toLowerCase().includes(termoBuscaCliente)),
        )
        .slice(0, 5)
    : [];

  // Ao sair do campo de nome ou de endereço, procura um cliente com o mesmo valor
  const verificarCliente = async (campo: CampoCliente) => {
    const valor = campo === 'nome' ? nomeCliente : enderecoCliente;
    if (clienteId !== null || !valor.trim()) return;
    try {
      const encontrados = await buscarClientesSemelhantes(campo === 'nome' ? { nome: valor } : { endereco: valor });
      const novos = encontrados.filter((c) => !recusados.current.has(c.id)).slice(0, 3);
      if (novos.length > 0) setSugestao((atual) => atual ?? { campo, clientes: novos });
    } catch {
      // Sem a api-clientes, o pedido segue e o cliente é cadastrado junto
    }
  };

  const preencherCliente = (cliente: Cliente) => {
    setNomeCliente(cliente.nome);
    setEnderecoCliente(cliente.endereco);
    setTelefone(cliente.telefone ?? '');
    setClienteId(cliente.id);
    setSugestao(null);
    setMostrarListaClientes(false);

    const matchCep = cliente.endereco.match(/\b(\d{5}-?\d{3})\b/);
    const cepSalvo = cliente.cep?.trim() || (matchCep ? matchCep[1] : '');
    if (cepSalvo) {
      setCep(cepSalvo);
    }
  };

  const limparClienteSelecionado = () => {
    setClienteId(null);
    setNomeCliente('');
    setEnderecoCliente('');
    setTelefone('');
    setCep('');
  };

  const recusarSugestao = () => {
    sugestao?.clientes.forEach((c) => recusados.current.add(c.id));
    setSugestao(null);
  };

  // Mudar o nome ou o endereço desfaz a escolha do cadastro existente
  const editarCliente = (campo: CampoCliente, valor: string) => {
    if (campo === 'nome') setNomeCliente(valor); else setEnderecoCliente(valor);
    setClienteId(null);
  };

  const calcularFrete = async () => {
    if (!endereco.trim() || !cep.trim()) { setErroFrete('Informe o endereço e o CEP.'); return; }
    setCotando(true); setErroFrete(null);
    try {
      const resultado = await cotarFrete(endereco.trim(), cep.trim());
      setFrete({ chave: chaveFrete, cotacao: resultado });
      if (resultado.taxaEntrega === null) setErroFrete(resultado.motivoRecusa ?? 'Endereço fora da área de entrega.');
    } catch (e) { setFrete(null); setErroFrete((e as Error).message); }
    finally { setCotando(false); }
  };

  const salvar = async () => {
    if (enviando.current) return;
    if (!nomeCliente.trim() || !enderecoCliente.trim() || itens.length === 0 || (!retirada && !cep.trim())) {
      setErro('Informe nome e endereço do cliente, produtos e o CEP para entrega.'); return;
    }
    if (cotacao && cotacao.taxaEntrega === null) {
      setErro(cotacao.motivoRecusa ?? 'Endereço fora da área de entrega.'); return;
    }
    enviando.current = true; setSalvando(true); setErro(null);
    try {
      const resultado = await iniciarVerificacaoPedido({
        ...(clienteId !== null
          ? { clienteId }
          : { cliente: { nome: nomeCliente.trim(), endereco: enderecoCliente.trim(), telefone: telefone.trim() } }),
        app: canal, metodoPagamento: pagamento,
        enderecoDestino: retirada ? 'Retirada no balcão' : endereco.trim(), cepDestino: retirada ? '' : cep.trim(), itens,
        // Sem cotação na tela, a api-pedidos calcula o frete ao criar a entrega
        ...(cotacao?.taxaEntrega != null && {
          custoEntrega: cotacao.taxaEntrega, distanciaKm: cotacao.distanciaKm,
          latitude: cotacao.destino.latitude, longitude: cotacao.destino.longitude,
        }),
      }, chave.current);
      chave.current = resultado.chave;
      let pedidoFinal = resultado.pedido;
      if (confirmacaoAutomatica && pedidoFinal.status === 'em_verificacao') {
        pedidoFinal = await atualizarVerificacaoPedido(
          pedidoFinal.id,
          'confirmar',
          pedidoFinal.versaoVerificacao,
          itens,
          true,
        );
      }
      onConcluir(pedidoFinal);
    } catch (e) { setErro((e as Error).message); }
    finally { enviando.current = false; setSalvando(false); }
  };

  return (
    <Cartao style={styles.formulario}>
      <Modal visible={sugestao !== null} transparent animationType="fade" onRequestClose={recusarSugestao}>
        <View style={styles.fundoModal}>
          <View style={[StyleSheet.absoluteFill, styles.veu, { backgroundColor: cores.textoPrincipal }]} />
          <Cartao style={styles.modal} accessibilityRole="alert">
            <Texto tamanho={18} peso={600}>Cliente já cadastrado</Texto>
            {sugestao?.clientes.map((c) => {
              const mesmoNome = mesmoTexto(c.nome, nomeCliente);
              const mesmoEndereco = mesmoTexto(c.endereco, enderecoCliente);
              const motivo = mesmoNome && mesmoEndereco ? 'nome e endereço' : mesmoNome ? 'nome' : 'endereço';
              return (
                <View key={c.id} style={styles.sugestao}>
                  <Texto>Já há um cliente com esse {motivo} ({descreverCliente(c)}). Preencher?</Texto>
                  <Botao rotulo="Preencher" variante="primario" onPress={() => preencherCliente(c)} />
                </View>
              );
            })}
            <Botao rotulo="Não, é outro cliente" onPress={recusarSugestao} />
          </Cartao>
        </View>
      </Modal>
      <Texto tamanho={20} peso={600}>Novo pedido manual</Texto>
      <View style={styles.cabecalhoCliente}>
        <Texto peso={500}>Cliente</Texto>
        <View style={styles.linha}>
          {clienteId !== null && (
            <Botao
              rotulo="Limpar dados"
              disabled={salvando}
              onPress={limparClienteSelecionado}
            />
          )}
          {clientesSalvos.length > 0 && (
            <Botao
              rotulo={
                mostrarListaClientes
                  ? 'Fechar clientes salvos'
                  : `Restaurar cliente (${clientesSalvos.length})`
              }
              icone="clientes"
              disabled={salvando}
              onPress={() => setMostrarListaClientes((aberto) => !aberto)}
            />
          )}
        </View>
      </View>

      {mostrarListaClientes && clientesSalvos.length > 0 && (
        <View style={[styles.painelClientesSalvos, { borderColor: cores.borda, backgroundColor: cores.fundo }]}>
          <Texto tamanho={13} peso={500} cor="textoSecundario">
            Toque em um cliente que já pediu para restaurar nome, endereço e telefone:
          </Texto>
          <View style={styles.listaClientesChips}>
            {clientesSalvos.slice(0, 12).map((c) => (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                onPress={() => preencherCliente(c)}
                style={[
                  styles.itemClienteSalvo,
                  {
                    borderColor: clienteId === c.id ? cores.brand : cores.borda,
                    backgroundColor: cores.superficie,
                  },
                ]}>
                <Texto peso={600} tamanho={14}>
                  {c.nome}{c.pedidos > 0 ? ` (${c.pedidos} ${c.pedidos === 1 ? 'pedido' : 'pedidos'})` : ''}
                </Texto>
                <Texto tamanho={12} cor="textoSecundario">
                  {[c.endereco, c.cep ? `CEP ${c.cep}` : null, c.telefone].filter(Boolean).join(' • ')}
                </Texto>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      <Campo rotulo="Nome do cliente" value={nomeCliente} onChangeText={(v) => editarCliente('nome', v)}
        onBlur={() => verificarCliente('nome')} editable={!salvando} />

      {!mostrarListaClientes && clientesCorrespondentes.length > 0 && (
        <View style={styles.linha}>
          <Texto tamanho={12} cor="textoSecundario">Clientes encontrados:</Texto>
          {clientesCorrespondentes.map((c) => (
            <Chip
              key={c.id}
              rotulo={`${c.nome} • ${c.endereco}`}
              onPress={() => preencherCliente(c)}
            />
          ))}
        </View>
      )}

      <Campo rotulo="Endereço do cliente" value={enderecoCliente} onChangeText={(v) => editarCliente('endereco', v)}
        onBlur={() => verificarCliente('endereco')} editable={!salvando} />
      <Campo rotulo="Telefone (opcional)" value={telefone} onChangeText={setTelefone} keyboardType="phone-pad" editable={!salvando} />
      {clienteId !== null ? (
        <Etiqueta rotulo="Dados restaurados de cliente já cadastrado" corPonto={cores.statusEntregue} />
      ) : (
        <Texto cor="textoSecundario">
          Se o cliente não estiver cadastrado, ele é salvo automaticamente junto com o pedido.
        </Texto>
      )}
      <View style={styles.linha}>
        {(['balcao', 'whatsapp'] as const).map((c) => <Chip key={c} rotulo={c === 'balcao' ? 'Balcão' : 'WhatsApp'} ativo={canal === c} onPress={salvando ? undefined : () => setCanal(c)} />)}
      </View>
      <Texto peso={500}>Forma de pagamento</Texto>
      <View style={styles.linha}>
        {['dinheiro', 'pix', 'cartao'].map((p) => <Chip key={p} rotulo={{ dinheiro: 'Dinheiro', pix: 'Pix', cartao: 'Cartão' }[p] ?? p} ativo={pagamento === p} onPress={salvando ? undefined : () => setPagamento(p)} />)}
      </View>
      <View style={styles.linha}>
        <Chip rotulo="Retirada" ativo={retirada} onPress={salvando ? undefined : () => setRetirada(true)} />
        <Chip rotulo="Entrega" ativo={!retirada} onPress={salvando ? undefined : () => setRetirada(false)} />
      </View>
      {!retirada && <><Texto cor="textoSecundario">A entrega vai para o endereço do cliente.</Texto>
        <Campo rotulo="CEP" value={cep} onChangeText={setCep} editable={!salvando} />
        <View style={styles.linha}>
          <Botao rotulo={cotando ? 'Calculando…' : 'Calcular frete'} icone="motoboy" disabled={salvando || cotando} onPress={calcularFrete} />
          {cotacao?.taxaEntrega != null && (
            <Texto cor="textoSecundario">
              Entrega: {formatarReais(cotacao.taxaEntrega)} • {cotacao.distanciaKm.toLocaleString('pt-BR')} km • cerca de {cotacao.duracaoEstimadaMinutos} min
            </Texto>
          )}
        </View>
        {erroFrete && <Texto cor="feedbackErro" accessibilityRole="alert">{erroFrete}</Texto>}
        {!cotacao && !erroFrete && <Texto cor="textoSecundario">O frete também é calculado ao criar o pedido.</Texto>}</>}
      <Texto peso={500}>Produtos</Texto>
      {carregando && <Texto>Carregando produtos…</Texto>}
      {!carregando && produtos.length === 0 && <Texto>Cadastre os produtos na tela de estoque.</Texto>}
      {produtos.map((p) => <View key={p.id} style={styles.linha}>
        <View style={styles.nome}><Texto peso={500}>{p.nome} • {formatarReais(p.preco)}</Texto><Texto cor="textoSecundario">Saldo: {p.quantidade} un.</Texto></View>
        <Botao rotulo="−" accessibilityLabel={`Remover uma unidade de ${p.nome}`} disabled={salvando || !quantidades[p.id]}
          onPress={() => setQuantidades((atual) => ({ ...atual, [p.id]: Math.max(0, (atual[p.id] ?? 0) - 1) }))} />
        <Texto>{quantidades[p.id] ?? 0}</Texto>
        <Botao rotulo="+" accessibilityLabel={`Adicionar uma unidade de ${p.nome}`} disabled={salvando || (quantidades[p.id] ?? 0) >= p.quantidade}
          onPress={() => setQuantidades((atual) => ({ ...atual, [p.id]: (atual[p.id] ?? 0) + 1 }))} />
      </View>)}
      {cotacao?.taxaEntrega != null && (
        <Texto cor="textoSecundario">Subtotal {formatarReais(subtotal)} + entrega {formatarReais(taxaEntrega)}</Texto>
      )}
      <Texto tamanho={20} peso={600}>Total: {formatarReais(total)}</Texto>
      <Texto cor="textoSecundario">Verifique o pedido para reservar os itens antes de conferir com o cliente.</Texto>
      {erro && <Texto cor="feedbackErro" accessibilityRole="alert">{erro}</Texto>}
      <View style={styles.linha}>
        <Botao
          rotulo={
            salvando
              ? confirmacaoAutomatica
                ? 'Confirmando…'
                : 'Verificando…'
              : confirmacaoAutomatica
                ? 'Criar e enviar para preparo'
                : 'Verificar pedido'
          }
          variante="primario"
          disabled={salvando || carregando || itens.length === 0}
          onPress={salvar}
        />
        <Botao rotulo="Fechar" disabled={salvando} onPress={onFechar} />
      </View>
    </Cartao>
  );
}

const styles = StyleSheet.create({
  formulario: { gap: Espacamento.large },
  cabecalhoCliente: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Espacamento.small,
  },
  painelClientesSalvos: {
    padding: Espacamento.medium,
    borderWidth: 1,
    borderRadius: Raio.small,
    gap: Espacamento.small,
  },
  listaClientesChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Espacamento.small,
  },
  itemClienteSalvo: {
    paddingHorizontal: Espacamento.medium,
    paddingVertical: Espacamento.small,
    borderWidth: 1,
    borderRadius: Raio.small,
    gap: 2,
    minWidth: 220,
  },
  linha: { flexDirection: 'row', flexWrap: 'wrap', gap: Espacamento.small, alignItems: 'center' },
  nome: { flex: 1, minWidth: 160 },
  fundoModal: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Espacamento.large },
  veu: { opacity: 0.4 },
  modal: { width: '100%', maxWidth: 480, gap: Espacamento.medium },
  sugestao: { gap: Espacamento.small, alignItems: 'flex-start' },
});
