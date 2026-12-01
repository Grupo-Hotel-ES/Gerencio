import { openBrowserAsync } from 'expo-web-browser';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { QrCode } from './qr-code';
import { Botao, Cartao, Chip, Divisor, Etiqueta, Texto } from './ui';

import { Espacamento, Raio } from '@/constants/tokens';
import type { Motoboy } from '@/data/motoboys';
import { COR_PAGAMENTO, formatarHora, formatarReais, STATUS, type Pedido } from '@/data/pedidos';
import { useCores } from '@/hooks/use-cores';
import { gerarLinkPagamentoPedido, type LinkPagamentoPedido } from '@/services/api-pagamentos';

export function OrderCard({
  pedido,
  onAvancar,
  onCancelar,
  ocupado = false,
  pagamentoOnline = false,
  motoboys = [],
  onVincularEntregador,
}: {
  pedido: Pedido;
  onAvancar?: () => void;
  onCancelar?: () => void;
  ocupado?: boolean;
  /** Stripe configurado na api-pagamentos. */
  pagamentoOnline?: boolean;
  motoboys?: Motoboy[];
  onVincularEntregador?: (entregadorId: number) => void;
}) {
  const [confirmarCancelamento, setConfirmarCancelamento] = useState(false);
  const [escolhendoEntregador, setEscolhendoEntregador] = useState(false);
  const [link, setLink] = useState<LinkPagamentoPedido | null>(null);
  const [gerandoLink, setGerandoLink] = useState(false);
  const [erroLink, setErroLink] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const cores = useCores();
  const ehEntregue = pedido.status === 'entregue';
  const pago = pedido.pagamento.tipo === 'pago';
  const podeGerarLink = !ehEntregue && pagamentoOnline && pedido.aceitaLinkPagamento && !pago;
  const podeCopiar = Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.clipboard;
  const entregadoresAtivos = motoboys.filter((m) => m.status !== 'inativo');
  const podeEscolherEntregador =
    !ehEntregue &&
    !pedido.ehRetirada &&
    pedido.numero > 0 &&
    Boolean(onVincularEntregador) &&
    entregadoresAtivos.length > 0;

  const gerarLink = async () => {
    setGerandoLink(true);
    setErroLink(null);
    try {
      setLink(await gerarLinkPagamentoPedido(pedido.numero));
    } catch (e) {
      setErroLink((e as Error).message);
    } finally {
      setGerandoLink(false);
    }
  };

  const copiarLink = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link.url);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };
  const status = STATUS[pedido.status];
  const corStatus = cores[status.cor];
  const primario = pedido.status === 'novo';

  return (
    <Cartao style={styles.container}>
      <View style={[styles.faixa, { backgroundColor: corStatus }]} />

      <View style={styles.linha}>
        <Texto tamanho={18} peso={500}>
          #{pedido.numero}
        </Texto>
        <Etiqueta rotulo={pedido.canal} corPonto={cores.textoSecundario} />
      </View>

      <Texto tamanho={13} cor="textoSecundario">{pedido.restaurante}</Texto>

      <View style={styles.linha}>
        <Texto tamanho={16} peso={500}>
          {pedido.cliente}
        </Texto>
        <Texto tamanho={13} cor="textoSecundario">
          {pedido.horario}
        </Texto>
      </View>

      <View style={styles.itens}>
        {pedido.itens.map((item) => (
          <Texto key={item} tamanho={16} style={styles.item}>
            {item}
          </Texto>
        ))}
      </View>

      <Texto tamanho={13} cor="textoSecundario">
        {pedido.entrega}
      </Texto>

      {podeEscolherEntregador && (
        <View style={styles.seletorEntregador}>
          <Pressable
            accessibilityRole="button"
            disabled={ocupado}
            onPress={() => setEscolhendoEntregador((aberto) => !aberto)}>
            <Texto tamanho={13} peso={500} cor="brand">
              {pedido.entregadorNome
                ? `Entregador: ${pedido.entregadorNome} (alterar)`
                : '+ Vincular motoboy à entrega'}
            </Texto>
          </Pressable>
          {escolhendoEntregador && (
            <View style={styles.chipsEntregadores}>
              {entregadoresAtivos.map((m) => (
                <Chip
                  key={m.id}
                  rotulo={m.nome}
                  ativo={pedido.entregadorId === m.id}
                  onPress={
                    ocupado
                      ? undefined
                      : () => {
                          setEscolhendoEntregador(false);
                          onVincularEntregador?.(m.id);
                        }
                  }
                />
              ))}
            </View>
          )}
        </View>
      )}

      <Etiqueta rotulo={pedido.pagamento.rotulo} corPonto={cores[COR_PAGAMENTO[pedido.pagamento.tipo]]} />

      <Divisor />

      <View style={styles.linha}>
        <Etiqueta rotulo={status.rotulo} corPonto={corStatus} />
        <View style={styles.valores}>
          <Texto tamanho={17} peso={500}>
            {formatarReais(pedido.total)}
          </Texto>
          {pedido.taxaEntrega > 0 && (
            <Texto tamanho={12} cor="textoSecundario">
              inclui entrega de {formatarReais(pedido.taxaEntrega)}
            </Texto>
          )}
        </View>
      </View>

      {status.acao && onAvancar && (
        <Pressable
          accessibilityRole="button"
          onPress={onAvancar}
          disabled={ocupado}
          accessibilityState={{ disabled: ocupado }}
          style={({ pressed }) => [
            styles.botao,
            primario
              ? { backgroundColor: cores.brand, borderColor: cores.brand }
              : { backgroundColor: cores.superficie, borderColor: cores.borda },
            pressed && styles.pressionado,
          ]}>
          <Texto peso={500} cor={primario ? 'textOnBrand' : 'textoPrincipal'}>
            {ocupado ? 'Salvando…' : status.acao}
          </Texto>
        </Pressable>
      )}
      {link ? (
        <View style={[styles.painelLink, { borderColor: cores.borda }]}>
          {pago ? (
            <Texto peso={500} cor="statusEntregue" style={styles.centro}>Pagamento confirmado</Texto>
          ) : (
            <>
              <Texto peso={500} style={styles.centro}>Escaneie para pagar com cartão ou Pix</Texto>
              <QrCode valor={link.url} />
              <Texto tamanho={13} cor="textoSecundario" style={styles.centro}>
                {formatarReais(Number(link.valor))} • válido até {formatarHora(new Date(link.expiraEm))}
              </Texto>
              {podeCopiar && (
                <Botao rotulo={copiado ? 'Link copiado' : 'Copiar link'} icone="copiar" onPress={copiarLink} />
              )}
              <Botao rotulo="Abrir página de pagamento" icone="setaDireita" onPress={() => openBrowserAsync(link.url)} />
            </>
          )}
          <Botao rotulo="Fechar" onPress={() => setLink(null)} />
        </View>
      ) : podeGerarLink && (
        <Botao
          rotulo={gerandoLink ? 'Gerando link…' : 'Gerar link de pagamento'}
          icone="pix"
          disabled={gerandoLink}
          onPress={gerarLink}
        />
      )}
      {erroLink && <Texto tamanho={13} cor="feedbackErro" accessibilityRole="alert">{erroLink}</Texto>}
      {!ehEntregue && pedido.status !== 'saiu_para_entrega' && onCancelar && (confirmarCancelamento ? (
        <View style={styles.itens}>
          <Texto>{pedido.status === 'novo' ? 'Cancelar este pedido?' : 'Cancelar este pedido e devolver as unidades reservadas ao estoque?'}</Texto>
          <Botao rotulo="Confirmar cancelamento" disabled={ocupado} onPress={onCancelar} />
          <Botao rotulo="Manter pedido" disabled={ocupado} onPress={() => setConfirmarCancelamento(false)} />
        </View>
      ) : (
        <Botao rotulo="Cancelar pedido" disabled={ocupado} onPress={() => setConfirmarCancelamento(true)} />
      ))}
    </Cartao>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: Espacamento.small,
    paddingTop: Espacamento.large,
    overflow: 'hidden',
  },
  // Faixa de 4px colada na borda superior para identificar o status sem ler o texto.
  faixa: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Espacamento.small,
  },
  valores: {
    alignItems: 'flex-end',
  },
  itens: {
    gap: Espacamento.xsmall,
  },
  item: {
    lineHeight: 22,
  },
  seletorEntregador: {
    gap: Espacamento.xsmall,
  },
  chipsEntregadores: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Espacamento.xsmall,
    paddingVertical: Espacamento.xsmall,
  },
  botao: {
    height: 44,
    borderRadius: Raio.small,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 'auto',
  },
  pressionado: {
    opacity: 0.85,
  },
  painelLink: {
    gap: Espacamento.small,
    padding: Espacamento.medium,
    borderWidth: 1,
    borderRadius: Raio.small,
  },
  centro: {
    textAlign: 'center',
  },
});
