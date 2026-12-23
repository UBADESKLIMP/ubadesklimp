import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * Os quatro visuais do painel. "Vidro" usa as cores do claro ou do escuro como
 * base e acrescenta fundo em degradê, cartões translúcidos e barras de vidro.
 */
export type AdminTheme = 'light' | 'dark' | 'glass-dark' | 'glass-light';

export const ADMIN_THEMES: { valor: AdminTheme; rotulo: string }[] = [
  { valor: 'light', rotulo: 'Claro' },
  { valor: 'dark', rotulo: 'Escuro' },
  { valor: 'glass-dark', rotulo: 'Vidro escuro' },
  { valor: 'glass-light', rotulo: 'Vidro claro' },
];

const STORAGE_KEY = 'ubadesklimp-admin-theme';
const CLASSES = ['admin-themed', 'admin-light', 'admin-dark', 'admin-glass', 'admin-glass-dark', 'admin-glass-light'];

const isTheme = (v: unknown): v is AdminTheme => ADMIN_THEMES.some((t) => t.valor === v);

const readStoredTheme = (): AdminTheme => {
  try {
    const salvo = window.localStorage.getItem(STORAGE_KEY);
    return isTheme(salvo) ? salvo : 'light';
  } catch {
    // Navegador com armazenamento bloqueado: segue o tema claro.
    return 'light';
  }
};

// O tema é um só para o painel inteiro (a tela de carregamento, o menu, o
// conteúdo): fica num estado compartilhado, e não dentro de cada componente.
// Antes cada pedaço lia o seu, e a escolha só valia depois que o menu montava.
let atual: AdminTheme = typeof window === 'undefined' ? 'light' : readStoredTheme();
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

const subscribe = (f: () => void) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};

// Escolhido em outra aba do mesmo navegador: esta acompanha.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && isTheme(e.newValue) && e.newValue !== atual) {
      atual = e.newValue;
      avisar();
    }
  });
}

// Cor da barra de título da janela do app (Ubadesk Painel): acompanha o fundo
// do visual escolhido, em vez de ficar sempre no azul da marca.
const COR_DA_BARRA: Record<AdminTheme, string> = {
  light: '#F5F6F3',
  dark: '#0E1315',
  'glass-dark': '#06121F',
  'glass-light': '#E4EDF7',
};

export const corDaBarraSalva = () => COR_DA_BARRA[atual];

const pintarBarra = (theme: AdminTheme) => {
  let metas = Array.from(document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
  if (metas.length === 0) {
    const m = document.createElement('meta');
    m.name = 'theme-color';
    document.head.appendChild(m);
    metas = [m];
  }
  metas.forEach((m) => m.setAttribute('content', COR_DA_BARRA[theme]));
};

const aplicar = (theme: AdminTheme) => {
  pintarBarra(theme);
  const body = document.body;
  const escuro = theme === 'dark' || theme === 'glass-dark';
  body.classList.remove(...CLASSES);
  body.classList.add('admin-themed', escuro ? 'admin-dark' : 'admin-light');
  if (theme === 'glass-dark' || theme === 'glass-light') {
    body.classList.add('admin-glass', theme === 'glass-dark' ? 'admin-glass-dark' : 'admin-glass-light');
  }
};

// As classes ficam no <body> enquanto o painel está montado (assim janelas e
// menus do Radix, que abrem fora da árvore do painel, também ficam no mesmo
// tema) e saem quando a pessoa volta para o site. Vários componentes pedem o
// tema ao mesmo tempo: só o último a sair limpa.
let emUso = 0;

/** Tira o visual do painel de uma tela que não é do painel. */
export const limparTemaDoPainel = () => document.body.classList.remove(...CLASSES);

export const useAdminTheme = () => {
  const theme = useSyncExternalStore(subscribe, () => atual, () => 'light' as AdminTheme);

  useEffect(() => {
    emUso += 1;
    return () => {
      emUso -= 1;
      if (emUso === 0) limparTemaDoPainel();
    };
  }, []);

  useEffect(() => {
    aplicar(theme);
  }, [theme]);

  const setTheme = useCallback((next: AdminTheme) => {
    atual = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // sem armazenamento: o tema vale só nesta visita
    }
    avisar();
  }, []);

  return { theme, setTheme };
};
