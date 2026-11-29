import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCode from 'qrcode';

import { Paleta, Raio } from '@/constants/tokens';

/**
 * QR Code desenhado com Views (sem SVG nem canvas), igual na web e no celular.
 * Módulos escuros vizinhos viram um único bloco por linha para reduzir a quantidade de Views.
 * Mantém sempre o tamanho fixo `tamanho × tamanho` (220×220 px por padrão), independentemente
 * da quantidade de paradas/caracteres na URL.
 */
export function QrCode({ valor, tamanho = 220 }: { valor: string; tamanho?: number }) {
  const { linhas, modulo } = useMemo(() => {
    const { modules } = QRCode.create(valor, { errorCorrectionLevel: 'L' });
    const lado = modules.size;
    const resultado: { inicio: number; largura: number }[][] = [];
    for (let linha = 0; linha < lado; linha++) {
      const blocos: { inicio: number; largura: number }[] = [];
      let coluna = 0;
      while (coluna < lado) {
        if (!modules.get(linha, coluna)) {
          coluna++;
          continue;
        }
        const inicio = coluna;
        while (coluna < lado && modules.get(linha, coluna)) coluna++;
        blocos.push({ inicio, largura: coluna - inicio });
      }
      resultado.push(blocos);
    }
    return { linhas: resultado, modulo: tamanho / lado };
  }, [valor, tamanho]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR Code"
      style={styles.moldura}>
      <View style={{ width: tamanho, height: tamanho, overflow: 'hidden' }}>
        {linhas.map((blocos, linha) => {
          const topo = Math.floor(linha * modulo);
          const fundo = Math.ceil((linha + 1) * modulo);
          const alturaLinha = Math.max(1, fundo - topo);
          return blocos.map(({ inicio, largura }) => {
            const esquerda = Math.floor(inicio * modulo);
            const direita = Math.ceil((inicio + largura) * modulo);
            const larguraBloco = Math.max(1, direita - esquerda);
            return (
              <View
                key={`${linha}-${inicio}`}
                style={[
                  styles.bloco,
                  {
                    top: topo,
                    left: esquerda,
                    width: larguraBloco,
                    height: alturaLinha,
                  },
                ]}
              />
            );
          });
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  moldura: {
    alignSelf: 'center',
    // Zona de silêncio exigida pelo padrão QR (4 módulos), aproximada em pixels
    padding: 16,
    borderRadius: Raio.small,
    backgroundColor: Paleta.branco,
  },
  bloco: {
    position: 'absolute',
    backgroundColor: Paleta.preto,
  },
});
