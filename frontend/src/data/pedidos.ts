import type { CoresTema } from '@/constants/tokens';

/** Status do pedido na api-pedidos (enum `StatusPedido` do backend). */
export type StatusPedido =
  | 'novo'
  | 'em_preparo'
  | 'pronto'
  | 'saiu_para_entrega'
  | 'entregue'
  | 'cancelado';

/** Status que aparecem na fila ativa do dashboard. */
export const STATUS_ATIVOS = ['novo', 'em_preparo', 'pronto', 'saiu_para_entrega'] as const satisfies StatusPedido[];
export type StatusAtivo = (typeof STATUS_ATIVOS)[number];
/** Status exibidos nas abas do dashboard de pedidos (fila ativa + entregues). */
export type StatusPainel = StatusAtivo | 'entregue';

/** Situação do pagamento exibida no cartão do pedido. */
export type SituacaoPagamento = {
  tipo: 'pago' | 'aguardando' | 'online_pendente' | 'na_entrega';
  rotulo: string;
};

export type Pedido = {
  numero: number;
  restaurante: string;
  canal: string;
  cliente: string;
  horario: string;
  itens: string[];
  entrega: string;
  status: StatusPainel;
  /** Itens + taxa de entrega. */
  total: number;
  taxaEntrega: number;
  pagamento: SituacaoPagamento;
  /** Pedidos próprios (WhatsApp, balcão) podem receber link de pagamento; os das plataformas não. */
  aceitaLinkPagamento: boolean;
  /** true quando é retirada no local/balcão (não exige entregador). */
  ehRetirada?: boolean;
  entregadorId?: number | null;
  entregadorNome?: string | null;
};

export const COR_PAGAMENTO: Record<SituacaoPagamento['tipo'], keyof CoresTema> = {
  pago: 'statusEntregue',
  aguardando: 'statusPreparando',
  online_pendente: 'statusPronto',
  na_entrega: 'textoSecundario',
};

export const STATUS: Record<
  StatusPainel,
  { rotulo: string; cor: keyof CoresTema; acao?: string; proximo?: StatusPedido }
> = {
  novo: { rotulo: 'Novo', cor: 'statusNovo', acao: 'Aceitar pedido', proximo: 'em_preparo' },
  em_preparo: {
    rotulo: 'Preparando',
    cor: 'statusPreparando',
    acao: 'Marcar como pronto',
    proximo: 'pronto',
  },
  pronto: {
    rotulo: 'Pronto',
    cor: 'statusPronto',
    acao: 'Confirmar saída',
    proximo: 'saiu_para_entrega',
  },
  saiu_para_entrega: {
    rotulo: 'Em entrega',
    cor: 'statusNovo',
    acao: 'Confirmar entrega',
    proximo: 'entregue',
  },
  entregue: {
    rotulo: 'Entregue',
    cor: 'statusEntregue',
  },
};

export function formatarReais(valor: number, casas = 2) {
  const numero = valor.toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
  return `R$ ${numero}`;
}

export function formatarHora(data: Date) {
  return data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
