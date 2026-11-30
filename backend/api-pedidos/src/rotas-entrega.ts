import { Router } from 'express'
import {
  db,
  parseId,
  StatusPedido,
  StatusEntregador,
  TipoFuncionario,
  ErroOperacao,
  mudarStatusPedido,
  obterCoordenadasEndereco,
  obterCoordenadasRestaurante,
  calcularRotaComParadas,
  calcularDistanciaHaversineKm,
  calcularTaxaEntregaRestaurante,
  calcularValorMotoboy,
  arredondar2Casas,
  FATOR_CORRECAO_VIARIA_TESE,
  resolverRestauranteId,
  type Coordenada,
} from '@geroncio/shared-db'

const routes = Router()

// O link do Google Maps aceita origem, destino e até 9 pontos intermediários
const MAXIMO_PARADAS = 10
const TRANSPORTES = ['moto', 'bicicleta', 'carro'] as const
type Transporte = (typeof TRANSPORTES)[number]
const VELOCIDADE_BICICLETA_KMPH = 15

type EntradaRota = {
  restauranteId: number
  pedidoIds: number[]
  transporte: Transporte
  entregadorId?: number | null
}

/** Valida o corpo comum às rotas. Os ids vêm na ordem de entrega; sem restauranteId, usa o principal. */
async function lerEntrada(corpo: any): Promise<EntradaRota> {
  const informado =
    corpo?.restauranteId === undefined || corpo?.restauranteId === null
      ? undefined
      : parseId(String(corpo.restauranteId))
  if (informado === null) throw new ErroOperacao(400, 'restauranteId inválido')
  const restauranteId = await resolverRestauranteId(informado)

  const pedidoIds = Array.isArray(corpo?.pedidoIds)
    ? corpo.pedidoIds.map((id: unknown) => parseId(String(id)))
    : []
  if (pedidoIds.length === 0 || pedidoIds.some((id: number | null) => id === null)) {
    throw new ErroOperacao(400, 'Informe pedidoIds com ao menos um pedido')
  }
  if (new Set(pedidoIds).size !== pedidoIds.length) {
    throw new ErroOperacao(400, 'Há pedidos repetidos na rota')
  }
  if (pedidoIds.length > MAXIMO_PARADAS) {
    throw new ErroOperacao(
      400,
      `A rota aceita no máximo ${MAXIMO_PARADAS} paradas (limite do Google Maps)`,
    )
  }

  const transporte = corpo?.transporte ?? 'moto'
  if (!TRANSPORTES.includes(transporte)) {
    throw new ErroOperacao(400, `transporte deve ser um de: ${TRANSPORTES.join(', ')}`)
  }

  let entregadorId: number | null | undefined = undefined
  if (corpo?.entregadorId !== undefined && corpo?.entregadorId !== null) {
    const parsedEntregador = parseId(String(corpo.entregadorId))
    if (parsedEntregador === null) throw new ErroOperacao(400, 'entregadorId inválido')
    entregadorId = parsedEntregador
  }

  return { restauranteId, pedidoIds, transporte, entregadorId }
}

/**
 * Carrega o restaurante e os pedidos da rota, na ordem pedida, com coordenadas.
 * Pedidos sem latitude/longitude são geocodificados agora e salvos.
 */
async function montarParadas({ restauranteId, pedidoIds }: EntradaRota) {
  const restaurante = await db.restaurante.findUnique({ where: { id: restauranteId } })
  if (!restaurante) throw new ErroOperacao(404, 'Restaurante não encontrado')

  const pedidos = await db.pedido.findMany({
    where: { id: { in: pedidoIds } },
    include: {
      cliente: { select: { nomeCliente: true } },
      entrega: true,
    },
  })
  const porId = new Map(pedidos.map((p) => [p.id, p]))

  const origem = await obterCoordenadasRestaurante(restaurante).catch((error: Error) => {
    throw new ErroOperacao(400, error.message)
  })

  const paradas = []
  // Em sequência: o Nominatim público aceita uma consulta por vez
  for (const id of pedidoIds) {
    const pedido = porId.get(id)
    if (!pedido || pedido.restauranteId !== restauranteId) {
      throw new ErroOperacao(404, `Pedido #${id} não encontrado neste restaurante`)
    }
    if (pedido.status !== StatusPedido.pronto) {
      throw new ErroOperacao(409, `Pedido #${id} não está pronto para entrega`)
    }
    if (!pedido.cepDestino.trim()) {
      throw new ErroOperacao(400, `Pedido #${id} é retirada no local`)
    }

    let coordenada: Coordenada
    if (pedido.latitude !== null && pedido.longitude !== null) {
      coordenada = { latitude: pedido.latitude, longitude: pedido.longitude }
    } else {
      const geo = await obterCoordenadasEndereco({
        endereco: pedido.enderecoDestino,
        cep: pedido.cepDestino,
        cidade: restaurante.cidade,
      }).catch(() => {
        throw new ErroOperacao(
          400,
          `Endereço do pedido #${id} não localizado no mapa ("${pedido.enderecoDestino}", CEP ${pedido.cepDestino})`,
        )
      })
      coordenada = { latitude: geo.latitude, longitude: geo.longitude }
      await db.pedido.update({ where: { id }, data: coordenada })
    }
    paradas.push({
      pedidoId: id,
      cliente: pedido.cliente?.nomeCliente ?? null,
      endereco: pedido.enderecoDestino,
      ...coordenada,
    })
  }

  return {
    restaurante,
    pedidosPorId: porId,
    origem: { nome: restaurante.nome, endereco: restaurante.endereco, ...origem },
    paradas,
  }
}

export function calcularCustoSequenciaKm(origem: Coordenada, sequencia: Coordenada[]): number {
  let total = 0
  let pontoAnterior: Coordenada = origem
  for (const p of sequencia) {
    total += calcularDistanciaHaversineKm(pontoAnterior, p)
    pontoAnterior = p
  }
  return total
}

/**
 * Ordena as paradas de um único entregador minimizando a distância total a partir da origem:
 * 1. Constrói uma rota inicial pelo vizinho mais próximo (Nearest-Neighbor).
 * 2. Refina com busca local 2-opt para eliminar cruzamentos na rota.
 */
export function otimizarSequenciaParadas<T extends Coordenada>(
  origem: Coordenada,
  paradas: T[],
): T[] {
  if (paradas.length <= 1) return [...paradas]

  const restantes = [...paradas]
  const rota: T[] = []
  let atual: Coordenada = origem

  while (restantes.length > 0) {
    let melhorIdx = 0
    let melhorDist = Infinity
    for (let i = 0; i < restantes.length; i++) {
      const d = calcularDistanciaHaversineKm(atual, restantes[i]!)
      if (d < melhorDist) {
        melhorDist = d
        melhorIdx = i
      }
    }
    const escolhido = restantes.splice(melhorIdx, 1)[0]!
    rota.push(escolhido)
    atual = escolhido
  }

  // Refinamento 2-opt para eliminar cruzamentos no percurso
  let melhorou = true
  while (melhorou) {
    melhorou = false
    for (let i = 0; i < rota.length - 1; i++) {
      for (let k = i + 1; k < rota.length; k++) {
        const candidata = [
          ...rota.slice(0, i),
          ...rota.slice(i, k + 1).reverse(),
          ...rota.slice(k + 1),
        ]
        if (calcularCustoSequenciaKm(origem, candidata) + 1e-6 < calcularCustoSequenciaKm(origem, rota)) {
          rota.splice(0, rota.length, ...candidata)
          melhorou = true
        }
      }
    }
  }

  return rota
}

/**
 * Distribui `paradas` entre os `motoboysDisponiveis` de modo a minimizar a soma das distâncias
 * das rotas e equilibrar a carga entre os entregadores livres:
 * 1. Usa K = min(motoboysDisponiveis.length, paradas.length) entregadores para que todos os
 *    entregadores necessários recebam entregas.
 * 2. Agrupa inicialmente por varredura angular (Sweep Algorithm a partir da origem do restaurante),
 *    garantindo que entregas na mesma direção/região fiquem no mesmo motoboy.
 * 3. Aplica busca local com trocas (Swap) e transferências (Relocate) entre motoboys, mantendo
 *    cada rota não-vazia e reduzindo a distância total somada (e o maior trecho individual).
 * 4. Otimiza a sequência interna de cada motoboy com `otimizarSequenciaParadas` (NN + 2-opt).
 */
export function distribuirParadasEntreMotoboys<
  TParada extends Coordenada,
  TMotoboy extends { id: number; nome: string },
>(
  origem: Coordenada,
  paradas: TParada[],
  motoboysDisponiveis: TMotoboy[],
): Array<{ entregador: TMotoboy; paradas: TParada[] }> {
  if (paradas.length === 0 || motoboysDisponiveis.length === 0) return []

  const k = Math.min(motoboysDisponiveis.length, paradas.length)
  const entregadoresUsados = motoboysDisponiveis.slice(0, k)

  if (k === 1) {
    return [
      {
        entregador: entregadoresUsados[0]!,
        paradas: otimizarSequenciaParadas(origem, paradas),
      },
    ]
  }

  // 1. Ordena as paradas pelo ângulo polar em relação ao restaurante (Sweep Algorithm)
  const paradasComAngulo = [...paradas].map((p) => ({
    parada: p,
    angulo: Math.atan2(p.latitude - origem.latitude, p.longitude - origem.longitude),
  }))
  paradasComAngulo.sort((a, b) => a.angulo - b.angulo)

  // Divide equilibradamente em K grupos contíguos pelo ângulo
  const grupos: TParada[][] = Array.from({ length: k }, () => [])
  const tamanhoBase = Math.floor(paradas.length / k)
  const sobra = paradas.length % k
  let cursor = 0
  for (let g = 0; g < k; g++) {
    const qtd = tamanhoBase + (g < sobra ? 1 : 0)
    grupos[g] = paradasComAngulo.slice(cursor, cursor + qtd).map((item) => item.parada)
    cursor += qtd
  }

  // Função objetivo: soma das distâncias das rotas otimizadas + leve penalidade por desequilíbrio extremo
  const limiteMaxPorGrupo = Math.ceil(paradas.length / k) + (paradas.length >= 4 ? 1 : 0)
  const avaliarParticao = (particao: TParada[][]) => {
    let somaDistancias = 0
    let maiorRota = 0
    for (const grupo of particao) {
      if (grupo.length === 0) return Infinity
      const seq = otimizarSequenciaParadas(origem, grupo)
      const dist = calcularCustoSequenciaKm(origem, seq)
      somaDistancias += dist
      if (dist > maiorRota) maiorRota = dist
    }
    // Prioriza a menor distância total e, como desempate, rotas mais equilibradas em tempo/distância
    return somaDistancias + 0.15 * maiorRota
  }

  // 2. Busca local: testa trocas (Swap) entre pares de grupos e transferências (Relocate)
  let melhorCusto = avaliarParticao(grupos)
  let houveMelhoria = true
  let iteracoes = 0

  while (houveMelhoria && iteracoes < 50) {
    houveMelhoria = false
    iteracoes++

    // 2a. Swap: troca uma parada do grupo A com uma parada do grupo B
    for (let g1 = 0; g1 < k; g1++) {
      for (let g2 = g1 + 1; g2 < k; g2++) {
        for (let i = 0; i < grupos[g1]!.length; i++) {
          for (let j = 0; j < grupos[g2]!.length; j++) {
            const temp = grupos[g1]![i]!
            grupos[g1]![i] = grupos[g2]![j]!
            grupos[g2]![j] = temp

            const novoCusto = avaliarParticao(grupos)
            if (novoCusto + 1e-6 < melhorCusto) {
              melhorCusto = novoCusto
              houveMelhoria = true
            } else {
              // Desfaz troca
              grupos[g2]![j] = grupos[g1]![i]!
              grupos[g1]![i] = temp
            }
          }
        }
      }
    }

    // 2b. Relocate: move uma parada do grupo g1 (se tiver > 1 parada) para g2 (se < limiteMaxPorGrupo)
    for (let g1 = 0; g1 < k; g1++) {
      if (grupos[g1]!.length <= 1) continue
      for (let g2 = 0; g2 < k; g2++) {
        if (g1 === g2 || grupos[g2]!.length >= limiteMaxPorGrupo) continue
        for (let i = 0; i < grupos[g1]!.length; i++) {
          const movida = grupos[g1]!.splice(i, 1)[0]!
          grupos[g2]!.push(movida)

          const novoCusto = avaliarParticao(grupos)
          if (novoCusto + 1e-6 < melhorCusto) {
            melhorCusto = novoCusto
            houveMelhoria = true
            break
          } else {
            grupos[g2]!.pop()
            grupos[g1]!.splice(i, 0, movida)
          }
        }
      }
    }
  }

  return entregadoresUsados.map((entregador, idx) => ({
    entregador,
    paradas: otimizarSequenciaParadas(origem, grupos[idx]!),
  }))
}

/** Grava ou atualiza o vínculo do motoboy na tabela Entrega de cada pedido, calculando valorMotoboy. */
async function vincularEntregadorAosPedidos(
  tx: any,
  restaurante: any,
  pedidosPorId: Map<number, any>,
  origem: Coordenada,
  paradas: Array<Coordenada & { pedidoId: number }>,
  entregadorId: number,
) {
  const percentualRepasse = restaurante.percentualRepasseMotoboy ?? 100

  for (const parada of paradas) {
    const id = parada.pedidoId
    const pedido = pedidosPorId.get(id)
    const entregaExistente = pedido?.entrega
    const distanciaParadaKm =
      entregaExistente?.distanciaKm ??
      arredondar2Casas(
        calcularDistanciaHaversineKm(origem, parada, FATOR_CORRECAO_VIARIA_TESE),
      )

    let custoEntregaEfetivo =
      entregaExistente?.custoEntrega !== undefined && entregaExistente?.custoEntrega !== null
        ? Number(entregaExistente.custoEntrega)
        : 0

    if (!entregaExistente) {
      const calculo = calcularTaxaEntregaRestaurante(distanciaParadaKm, {
        taxaEntregaBase: Number(restaurante.taxaEntregaBase),
        kmInclusosTaxaBase: restaurante.kmInclusosTaxaBase,
        custoPorKmAdicional: Number(restaurante.custoPorKmAdicional),
        distanciaMaximaKm: restaurante.distanciaMaximaKm,
        percentualRepasseMotoboy: percentualRepasse,
      })
      custoEntregaEfetivo = calculo.taxaEntrega ?? Number(restaurante.taxaEntregaBase)
    }

    const valorMotoboyEfetivo =
      entregaExistente?.valorMotoboy !== undefined && entregaExistente?.valorMotoboy !== null
        ? Number(entregaExistente.valorMotoboy)
        : calcularValorMotoboy(custoEntregaEfetivo, percentualRepasse)

    await tx.entrega.upsert({
      where: { pedidoId: id },
      update: {
        entregadorId,
        valorMotoboy: valorMotoboyEfetivo,
        ...(entregaExistente?.distanciaKm == null && { distanciaKm: distanciaParadaKm }),
      },
      create: {
        pedidoId: id,
        entregadorId,
        distanciaKm: distanciaParadaKm,
        custoEntrega: custoEntregaEfetivo,
        valorMotoboy: valorMotoboyEfetivo,
      },
    })
  }
}

/** Link do Google Maps com a rota completa: restaurante → paradas na ordem → última parada. */
function linkGoogleMaps(origem: Coordenada, paradas: Coordenada[], transporte: Transporte) {
  const ponto = (c: Coordenada) => `${c.latitude},${c.longitude}`
  const parametros = new URLSearchParams({
    api: '1',
    origin: ponto(origem),
    destination: ponto(paradas[paradas.length - 1]!),
    // Moto não existe no link do Google Maps: usa o modo carro
    travelmode: transporte === 'bicicleta' ? 'bicycling' : 'driving',
  })
  if (paradas.length > 1) parametros.set('waypoints', paradas.slice(0, -1).map(ponto).join('|'))
  return `https://www.google.com/maps/dir/?${parametros}`
}

function responderErro(res: any, error: any, mensagem: string) {
  if (error instanceof ErroOperacao) {
    res.status(error.status).json({ error: error.message })
    return
  }
  res.status(500).json({ error: mensagem, detalhe: error.message })
}

// ============================================
// ROTAS DE ENTREGA
// ============================================

// 1. CALCULAR ROTA (traçado pelas vias, distância e duração, para o mapa)
routes.post('/rotas/calcular', async (req, res) => {
  try {
    const entrada = await lerEntrada(req.body)
    const { origem, paradas: paradasOriginais } = await montarParadas(entrada)
    const paradas = req.body?.otimizar
      ? otimizarSequenciaParadas(origem, paradasOriginais)
      : paradasOriginais
    const rota = await calcularRotaComParadas([origem, ...paradas])

    // O OSRM público só tem perfil de carro; para bicicleta, estima pela velocidade média
    const duracaoMinutos =
      entrada.transporte === 'bicicleta'
        ? Math.max(1, Math.round((rota.distanciaKm / VELOCIDADE_BICICLETA_KMPH) * 60))
        : rota.duracaoMinutos

    res.json({
      origem,
      paradas,
      pedidoIds: paradas.map((p) => p.pedidoId),
      ...rota,
      duracaoMinutos,
    })
  } catch (error: any) {
    responderErro(res, error, 'Erro ao calcular a rota')
  }
})

// 2. OTIMIZAR ROTA E DISTRIBUIR AUTOMATICAMENTE ENTRE OS MOTOBOYS DISPONÍVEIS
routes.post('/rotas/otimizar', async (req, res) => {
  try {
    const entrada = await lerEntrada(req.body)
    const { restaurante, pedidosPorId, origem, paradas: paradasOriginais } = await montarParadas(entrada)

    // Busca todos os motoboys com status "disponivel"
    const motoboysDisponiveis = await db.funcionario.findMany({
      where: {
        tipo: TipoFuncionario.ENTREGADOR,
        status: StatusEntregador.disponivel,
      },
      orderBy: { id: 'asc' },
    })

    // Se houver motoboys disponíveis, distribui os pedidos entre eles minimizando a distância total
    // e já grava a atribuição (Entrega.entregadorId) no banco!
    if (motoboysDisponiveis.length > 0) {
      const alocacao = distribuirParadasEntreMotoboys(
        origem,
        paradasOriginais,
        motoboysDisponiveis,
      )

      await db.$transaction(async (tx) => {
        for (const grupo of alocacao) {
          await vincularEntregadorAosPedidos(
            tx,
            restaurante,
            pedidosPorId,
            origem,
            grupo.paradas,
            grupo.entregador.id,
          )
        }
      })

      const distribuicao = []
      let distanciaTotalDistribuidaKm = 0

      for (const grupo of alocacao) {
        const rotaGrupo = await calcularRotaComParadas([origem, ...grupo.paradas])
        const duracaoMinutos =
          entrada.transporte === 'bicicleta'
            ? Math.max(1, Math.round((rotaGrupo.distanciaKm / VELOCIDADE_BICICLETA_KMPH) * 60))
            : rotaGrupo.duracaoMinutos

        distanciaTotalDistribuidaKm = arredondar2Casas(
          distanciaTotalDistribuidaKm + rotaGrupo.distanciaKm,
        )

        distribuicao.push({
          entregador: {
            id: grupo.entregador.id,
            nome: grupo.entregador.nome,
            telefone: grupo.entregador.telefone,
          },
          pedidoIds: grupo.paradas.map((p) => p.pedidoId),
          origem,
          paradas: grupo.paradas,
          ...rotaGrupo,
          duracaoMinutos,
        })
      }

      const primeira = distribuicao[0]!
      res.json({
        origem,
        paradas: primeira.paradas,
        pedidoIds: primeira.pedidoIds,
        geometria: primeira.geometria,
        distanciaKm: primeira.distanciaKm,
        duracaoMinutos: primeira.duracaoMinutos,
        metodoCalculo: primeira.metodoCalculo,
        entregadorId: primeira.entregador.id,
        nomeEntregador: primeira.entregador.nome,
        distanciaTotalDistribuidaKm,
        distribuicao,
      })
      return
    }

    // Fallback caso não haja nenhum motoboy cadastrado como "disponivel": otimiza a sequência única
    const paradas = otimizarSequenciaParadas(origem, paradasOriginais)
    const rota = await calcularRotaComParadas([origem, ...paradas])

    const duracaoMinutos =
      entrada.transporte === 'bicicleta'
        ? Math.max(1, Math.round((rota.distanciaKm / VELOCIDADE_BICICLETA_KMPH) * 60))
        : rota.duracaoMinutos

    res.json({
      origem,
      paradas,
      pedidoIds: paradas.map((p) => p.pedidoId),
      ...rota,
      duracaoMinutos,
      distanciaTotalDistribuidaKm: rota.distanciaKm,
      distribuicao: [],
    })
  } catch (error: any) {
    responderErro(res, error, 'Erro ao otimizar e distribuir a rota')
  }
})

// 3. EXPORTAR ROTA (link do Google Maps; vincula motoboy se informado e marca pedidos como "saiu_para_entrega")
routes.post('/rotas/exportar', async (req, res) => {
  try {
    const entrada = await lerEntrada(req.body)
    const { restaurante, pedidosPorId, origem, paradas } = await montarParadas(entrada)

    let entregador: { id: number; nome: string } | null = null
    if (entrada.entregadorId !== undefined && entrada.entregadorId !== null) {
      const encontrado = await db.funcionario.findUnique({
        where: { id: entrada.entregadorId },
      })
      if (!encontrado) throw new ErroOperacao(404, 'Entregador não encontrado')
      entregador = { id: encontrado.id, nome: encontrado.nome }
    }

    const url = linkGoogleMaps(origem, paradas, entrada.transporte)

    // Tudo ou nada: se algum pedido mudou de status no meio do caminho, nenhum sai
    await db.$transaction(async (tx) => {
      for (const parada of paradas) {
        await mudarStatusPedido(tx, parada.pedidoId, StatusPedido.saiu_para_entrega)
      }

      if (entregador) {
        await vincularEntregadorAosPedidos(
          tx,
          restaurante,
          pedidosPorId,
          origem,
          paradas,
          entregador.id,
        )
        await tx.funcionario.update({
          where: { id: entregador.id },
          data: { status: StatusEntregador.em_entrega },
        })
      }
    })

    res.json({
      url,
      pedidoIds: entrada.pedidoIds,
      status: StatusPedido.saiu_para_entrega,
      entregadorId: entregador?.id ?? null,
      nomeEntregador: entregador?.nome ?? null,
    })
  } catch (error: any) {
    responderErro(res, error, 'Erro ao exportar a rota')
  }
})

export default routes
