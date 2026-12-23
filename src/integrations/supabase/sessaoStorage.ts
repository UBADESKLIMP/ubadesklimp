/**
 * Onde o login fica guardado. No computador do ponto (estação registrada) vale
 * só enquanto a janela estiver aberta: quem entra no painel ali não deixa o
 * login para o próximo. Nos outros aparelhos continua lembrado.
 */
const eEstacao = () => Boolean(localStorage.getItem('ubadesklimp.ponto.estacao'));

export const sessaoStorage = {
  getItem: (k: string) => {
    if (!eEstacao()) return localStorage.getItem(k);
    localStorage.removeItem(k); // login antigo que tinha ficado salvo no PC
    return sessionStorage.getItem(k);
  },
  setItem: (k: string, v: string) => (eEstacao() ? sessionStorage : localStorage).setItem(k, v),
  removeItem: (k: string) => {
    localStorage.removeItem(k);
    sessionStorage.removeItem(k);
  },
};
