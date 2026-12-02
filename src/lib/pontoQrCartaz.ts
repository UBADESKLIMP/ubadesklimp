import jsPDF from 'jspdf';
import QRCode from 'qrcode';

interface Cartaz {
  local: string;
  token: string;
  /** Base do site, pra montar o link que a câmera do celular vai abrir. */
  origem?: string;
  tamanho?: 'miniatura' | 'grande';
}

/**
 * Miniatura (7 × 9 cm) pra recortar, ou cartaz A4 inteiro. É o único
 * lugar onde o token aparece — depois de impresso, o banco só tem o hash.
 * Rotacionar o QR gera um token novo e mata o cartão antigo na hora.
 */
export const baixarCartazQr = async ({ local, token, origem, tamanho = 'miniatura' }: Cartaz) => {
  const base = origem ?? window.location.origin;
  const url = `${base}/ponto/q/${token}`;

  // Correção 'Q': aguenta risco e sujeira sem deixar o código miúdo demais.
  const imagem = await QRCode.toDataURL(url, {
    errorCorrectionLevel: 'Q',
    margin: 1,
    width: 900,
  });

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const centro = doc.internal.pageSize.getWidth() / 2;
  const arquivo = `qr-ponto-${local.toLowerCase().replace(/[^a-z0-9]+/g, '-')}${tamanho === 'grande' ? '-grande' : ''}.pdf`;

  if (tamanho === 'grande') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(30);
    doc.text('BATER PONTO', centro, 32, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(18);
    doc.text(local, centro, 44, { align: 'center' });
    doc.addImage(imagem, 'PNG', centro - 55, 56, 110, 110);
    doc.setFontSize(14);
    doc.text('Aponte a câmera do seu celular para o código', centro, 182, { align: 'center' });
    doc.setFontSize(11);
    doc.text('Sem o Wi-Fi da loja, a batida vai para o administrador autorizar.', centro, 192, {
      align: 'center',
    });
    doc.setFontSize(8);
    doc.setTextColor(130);
    doc.text(`impresso em ${new Date().toLocaleDateString('pt-BR')} — se trocarem o código, este cartaz para de funcionar`, centro, 282, { align: 'center' });
    doc.save(arquivo);
    return;
  }

  const topo = 20;

  doc.setDrawColor(200);
  doc.setLineWidth(0.2);
  doc.roundedRect(centro - 35, topo, 70, 90, 3, 3);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('PONTO', centro, topo + 12, { align: 'center' });

  doc.addImage(imagem, 'PNG', centro - 28, topo + 17, 56, 56);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Aponte a câmera do celular', centro, topo + 80, { align: 'center' });

  // Local e data servem pra saber qual cartão é o que ainda vale.
  doc.setFontSize(6);
  doc.setTextColor(140);
  doc.text(`${local} · ${new Date().toLocaleDateString('pt-BR')}`, centro, topo + 86, {
    align: 'center',
  });

  doc.save(arquivo);
};
