import jsPDF from 'jspdf';
import QRCode from 'qrcode';

interface Cartaz {
  local: string;
  token: string;
  /** Base do site, pra montar o link que a câmera do celular vai abrir. */
  origem?: string;
}

/**
 * Cartão pequeno (7 × 9 cm) numa folha A4, pra recortar na linha. É o único
 * lugar onde o token aparece — depois de impresso, o banco só tem o hash.
 * Rotacionar o QR gera um token novo e mata o cartão antigo na hora.
 */
export const baixarCartazQr = async ({ local, token, origem }: Cartaz) => {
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

  doc.save(`qr-ponto-${local.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
};
