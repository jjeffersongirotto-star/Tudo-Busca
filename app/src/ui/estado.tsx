/** Estado do app: dados, seleção do card, filtros, favoritos, avisos e o botão ⟳. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import type { Dados, Produto } from '@/logica/tipos';
import { separarSecoes, produtosSel as produtosSelL, mudarSelecao, secaoAtual, itemAtual, nomeSel, categoriaBusca, nomeCategoriaBusca, SELECAO_PADRAO, type Selecao } from '@/logica/secoes';
import { calcularNotas } from '@/logica/nota';
import { calcularOfertas } from '@/logica/ofertas';
import { calcularDestaques, type Destaque } from '@/logica/destaques';
import { contextoCupons, precoComCupom, chaveNaoFuncionou, definirNaoFuncionou } from '@/logica/cupons';
import { FILTROS_PADRAO, POR_PAGINA, type EstadoFiltros } from '@/logica/filtros';
import { FILTROS_G_PADRAO, type EstadoFiltrosG } from '@/logica/ofertas';
import { decidirVersao, type ResultadoVersao, type RespostaVersao } from '@/logica/versao';
import { carregarLocal, aplicarDados, DADOS_VAZIOS } from '@/dados/repositorio';
import { buscarDados, buscarDadosGithub, lerVersao, lerNativoDireto } from '@/dados/api';
import { buscarCategoria, resumoBusca } from '@/dados/busca';
import { lerNaoFuncionou, guardarNaoFuncionou, lerFavoritos, guardarFavoritos, lerSelecao, guardarSelecao, lerTexto, gravarTexto, CHAVES } from '@/dados/armazenamento';
import { VERSAO_WEB } from '@/versaoApp';

export type TipoAviso = 'ok' | 'erro' | 'info' | 'versao';
export interface Aviso { tipo: TipoAviso; texto: string; detalhe?: string; versao?: {link?: string; pagina?: string; nova: string; atual: string} }
export interface FiltrosCupomUI { loja: string; cat: string; velhos: boolean; todos: boolean }

export const NATIVO = Platform.OS !== 'web';
export const VERSAO_NATIVA = NATIVO ? Application.nativeApplicationVersion : null;

function useEstadoApp() {
  const [dados, setDados] = useState<Dados>(DADOS_VAZIOS);
  const [carregado, setCarregado] = useState(false);
  const [novos, setNovos] = useState<Set<string>>(new Set());
  const [favs, setFavs] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<Selecao>(SELECAO_PADRAO);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());
  const [limite, setLimite] = useState(POR_PAGINA);
  const [limiteCupons, setLimiteCupons] = useState(50);
  const [filtros, setFiltrosE] = useState<EstadoFiltros>(FILTROS_PADRAO);
  const [filtrosG, setFiltrosGE] = useState<EstadoFiltrosG>(FILTROS_G_PADRAO);
  const [filtrosCupom, setFiltrosCupomE] = useState<FiltrosCupomUI>({loja: '', cat: '', velhos: false, todos: false});
  const [cuponsAbertos, setCuponsAbertos] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [dica, setDica] = useState<ResultadoVersao>(null);
  const [atualizando, setAtualizando] = useState(false);
  const naoFuncionou = useRef<Set<string>>(new Set());
  const dadosRef = useRef(dados);
  const servidorForaAte = useRef(0);
  useEffect(() => { dadosRef.current = dados; }, [dados]);

  // carga: cópia do aparelho na hora; depois a última coleta automática (GitHub, sem acordar o servidor); o servidor só se o GitHub falhar
  useEffect(() => {
    let vivo = true;
    (async () => {
      setAviso({tipo: 'info', texto: '⏳ Carregando as ofertas…'});
      // cada parte se protege: um erro na cópia guardada não pode impedir de baixar as ofertas (a tela ficava vazia)
      const vazio = {dados: DADOS_VAZIOS, novos: new Set<string>(), temDados: false};
      // tempo limite também no conjunto (cópia guardada + vistos): se travar, segue e baixa do GitHub
      const local = await Promise.race([carregarLocal().catch(() => vazio), new Promise<typeof vazio>(r => setTimeout(() => r(vazio), 9000))]);
      const [f, s, nf] = await Promise.all([lerFavoritos().catch(() => new Set<string>()), lerSelecao().catch(() => SELECAO_PADRAO), lerNaoFuncionou().catch(() => new Set<string>())]);
      if (!vivo) return;
      naoFuncionou.current = nf; definirNaoFuncionou(nf);
      setDados(local.dados); setNovos(local.novos); setFavs(f); setSel(s); setCarregado(local.temDados);
      try {
        const novo = await buscarDadosGithub().catch(() => buscarDados(20000));
        const r = await aplicarDados(local.dados, novo);
        if (!vivo) return;
        if (r) { setDados(r.dados); setNovos(r.novos); }
        const final = r ? r.dados : local.dados;
        setAviso({tipo: 'ok', texto: `✔ Carregados os preços da última coleta (${final.ultimaAtualizacaoTexto || novo.ultimaAtualizacaoTexto || ''}).`});
      } catch {
        if (vivo) setAviso(local.temDados
          ? {tipo: 'erro', texto: `Não consegui baixar as ofertas novas agora. Mostrando as de ${local.dados.ultimaAtualizacaoTexto || 'antes'}; toque em ⟳ para tentar de novo.`}
          : {tipo: 'erro', texto: 'Não consegui baixar as ofertas agora. Confira a internet e toque em ⟳.'});
      } finally { if (vivo) setCarregado(true); }
    })();
    return () => { vivo = false; };
  }, []);

  const {pcs, jogos} = useMemo(() => separarSecoes(dados.produtos), [dados]);
  const {notas, melhorCb} = useMemo(() => calcularNotas(pcs), [pcs]);
  const ofertas = useMemo(() => calcularOfertas(jogos), [jogos]);
  // destaques pelo preço que se paga (com o cupom que com certeza vale). Calculados DEPOIS de mostrar as ofertas:
  // avaliar os cupons de centenas de produtos leva alguns segundos no celular e não pode segurar a abertura.
  const [destaques, setDestaques] = useState<Destaque[]>([]);
  useEffect(() => {
    if (!dados.produtos.length) return;
    // só o cupom que com certeza vale (quadro verde); o "se valer" (itens selecionados) não conta para destaque
    const pago = (n: Produto) => precoComCupom(dados.cupons, n).melhor?.a.estimado ?? n.precoNum ?? 1e12;
    // em pedaços de 60 produtos com pausa entre eles: a tela continua respondendo (toques, contador do download…)
    // enquanto os preços com cupom vão sendo calculados e guardados; no fim o cálculo dos destaques usa o que já foi guardado
    let cancelado = false;
    const pausa = (ms: number) => new Promise(r => setTimeout(r, ms));
    (async () => {
      await pausa(400);
      const lista = dados.produtos.filter(n => n.precoNum && !n.precoAntigo);
      for (let i = 0; i < lista.length && !cancelado; i += 60) {
        for (const n of lista.slice(i, i + 60)) pago(n);
        await pausa(0);
      }
      if (!cancelado) setDestaques(calcularDestaques(dados.produtos, pago));
    })();
    return () => { cancelado = true; };
  }, [dados]);
  // destaques: de tudo ao abrir; depois que a pessoa escolhe uma seção, só dela
  const [escolheu, setEscolheu] = useState(false);
  const prodSel = useMemo(() => produtosSelL(sel, pcs, jogos), [sel, pcs, jogos]);
  const ctxCupons = useMemo(() => contextoCupons(secaoAtual(sel), nomeSel(sel), prodSel, itemAtual(sel)?.cupom), [sel, prodSel]);
  const produtoSelecionado = useMemo(() => dados.produtos.find(n => n.id === selecionadoId) || null, [dados, selecionadoId]);

  const escolher = useCallback((nova: Partial<Selecao>) => {
    setSel(atual => {
      const s = mudarSelecao(atual, nova); guardarSelecao(s);
      const ps = produtosSelL(s, separarSecoes(dadosRef.current.produtos).pcs, separarSecoes(dadosRef.current.produtos).jogos);
      setSelecionadoId(id => (id && ps.some(n => n.id === id) ? id : null));
      return s;
    });
    setLimite(POR_PAGINA); setLimiteCupons(50); setFiltrosCupomE(f => ({...f, loja: '', cat: ''}));
    setEscolheu(true);
  }, []);

  // 👎 "Não funcionou" (ou desfazer): guarda no aparelho e refaz os preços com cupom (novo array de cupons = caches novos)
  const marcarNaoFuncionou = useCallback((codigo: string, n: Produto) => {
    const x = new Set(naoFuncionou.current), k = chaveNaoFuncionou(codigo, n);
    if (x.has(k)) x.delete(k); else x.add(k);
    naoFuncionou.current = x; definirNaoFuncionou(x); guardarNaoFuncionou(x);
    setDados(d => ({...d, cupons: [...d.cupons]}));
  }, []);
  const alternarFav = useCallback((id: string) => setFavs(f => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); guardarFavoritos(n); return n; }), []);
  const alternarExp = useCallback((id: string) => setExpandidos(f => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const setFiltros = useCallback((m: Partial<EstadoFiltros>) => { setFiltrosE(f => ({...f, ...m})); setLimite(POR_PAGINA); }, []);
  const setFiltroSel = useCallback((id: string, v: string) => { setFiltrosE(f => ({...f, sel: {...f.sel, [id]: v}})); setLimite(POR_PAGINA); }, []);
  const limparFiltros = useCallback(() => { setFiltrosE(FILTROS_PADRAO); setLimite(POR_PAGINA); }, []);
  const setFiltrosG = useCallback((m: Partial<EstadoFiltrosG>) => { setFiltrosGE(f => ({...f, ...m})); setLimite(POR_PAGINA); }, []);
  const setFiltroSelG = useCallback((id: string, v: string) => { setFiltrosGE(f => ({...f, sel: {...f.sel, [id]: v}})); setLimite(POR_PAGINA); }, []);
  const limparFiltrosG = useCallback(() => { setFiltrosGE(FILTROS_G_PADRAO); setLimite(POR_PAGINA); }, []);
  const setFiltrosCupom = useCallback((m: Partial<FiltrosCupomUI>) => { setFiltrosCupomE(f => ({...f, ...m})); setLimiteCupons(50); }, []);

  const copiar = useCallback(async (t?: string) => { if (!t) return false; try { await Clipboard.setStringAsync(t); return true; } catch { return false; } }, []);

  const mostrarDica = useCallback(async (v: ResultadoVersao) => {
    if (!v || (v.tipo !== 'pagina' && v.tipo !== 'sugestao')) return;
    if (await lerTexto(CHAVES.dicaFechada) === v.versao) return;
    setDica(v);
  }, []);
  const fecharDica = useCallback(() => { if (dica?.tipo === 'pagina' || dica?.tipo === 'sugestao') gravarTexto(CHAVES.dicaFechada, dica.versao); setDica(null); }, [dica]);

  const verificarVersao = useCallback(async () => {
    let v: RespostaVersao | null = null;
    try { v = await lerVersao(); } catch { v = null; }
    // App baixado: se o servidor não souber do APK mais novo (ou não responder), confere direto no repositório (só sugestão)
    if (NATIVO && !v?.nativoNovo?.versao) {
      const nat = await lerNativoDireto();
      if (nat) v = {...(v || {}), nativoNovo: nat};
    }
    return decidirVersao(v, {nativo: NATIVO, versaoNativa: VERSAO_NATIVA, versaoWeb: VERSAO_WEB});
  }, []);

  /** ⟳: pesquisa só o card selecionado. App nativo desatualizado: avisa e só pesquisa depois de atualizar. Web nunca trava. */
  const atualizar = useCallback(async () => {
    if (atualizando) return;
    setAtualizando(true);
    // no app instalado, o ⟳ também procura código novo (OTA); o aviso em topo.tsx baixa e oferece aplicar
    if (NATIVO && Updates.isEnabled) Updates.checkForUpdateAsync().catch(() => {});
    // versão do app: em paralelo, sem segurar o ⟳ (só avisa se o APK instalado ficou velho demais)
    verificarVersao().then(nova => {
      if (NATIVO && nova && nova.tipo === 'app') {
        setAviso({tipo: 'versao', texto: `🆕 Nova versão disponível do app para Android: ${nova.versao} (o seu é ${VERSAO_NATIVA}).`,
          detalhe: 'Abra o APK baixado e toque em Atualizar (os favoritos continuam no aparelho).',
          versao: {link: nova.link, pagina: nova.pagina, nova: nova.versao, atual: VERSAO_NATIVA || '?'}});
      } else mostrarDica(nova);
    }).catch(() => {});
    const inicio = Date.now();
    const seg = () => Math.round((Date.now() - inicio) / 1000);
    let relogio: ReturnType<typeof setInterval> | null = null;
    try {
      // 1) na hora: a coleta automática mais recente (GitHub, a cada 30 min) — os preços aparecem em 1–2 s
      setAviso({tipo: 'info', texto: '🔄 Baixando a coleta mais recente…'});
      let atual = dadosRef.current;
      const g = await buscarDadosGithub(20000).then(d => aplicarDados(atual, d)).catch(() => null);
      if (g) { setDados(g.dados); setNovos(g.novos); atual = g.dados; }
      const quando = atual.ultimaAtualizacaoTexto || 'não informado';
      // próxima coleta automática (a cada 30 min, minutos 7 e 37; o GitHub às vezes atrasa alguns minutos)
      const ult = Date.parse(atual.ultimaAtualizacao || '');
      const proxima = Number.isFinite(ult) ? new Date(ult + 30 * 60000).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'}) : '';
      const okColeta = {tipo: 'ok' as const, texto: `✔ Preços atualizados: coleta automática de ${quando}.${proxima ? ` Próxima por volta das ${proxima}.` : ''}`};
      // servidor de busca na hora falhou há pouco: não tenta de novo por 15 min (o ⟳ fica instantâneo)
      if (Date.now() < servidorForaAte.current) {
        setAviso({...okColeta, detalhe: 'A busca na hora nas lojas está fora do ar no momento; a coleta automática segue normal.'});
        return;
      }
      // 2) busca na hora nas lojas (servidor), com contador para ver que não travou
      const cat = categoriaBusca(sel), nomeCat = nomeCategoriaBusca(sel);
      let fase = `🔎 Coleta de ${quando} carregada. Pedindo busca na hora às lojas`;
      const mostrar = () => setAviso({tipo: 'info', texto: `${fase}… ${seg()}s`, detalhe: 'Pode levar até 1 minuto. Os preços já mostrados são da coleta automática.'});
      mostrar();
      relogio = setInterval(mostrar, 1000);
      const r = await buscarCategoria(cat, p => {
        if (p.tipo === 'acordando') fase = `☕ Coleta de ${quando} carregada. Acordando o servidor de busca na hora`;
        else if (p.tipo === 'fila') fase = `⏳ ${nomeCat}: na fila — outra busca está terminando`;
        else if (p.tipo === 'buscando') fase = `🔎 Buscando preços de ${nomeCat} nas lojas`;
        mostrar();
      });
      clearInterval(relogio); relogio = null;
      const depois = dadosRef.current;
      if (!r.ok) {
        // não é erro para quem usa: os preços já vieram da coleta automática; o detalhe técnico fica só no registro
        servidorForaAte.current = Date.now() + 15 * 60000;
        console.warn('busca na hora indisponível:', r.mensagem);
        setAviso({...okColeta, detalhe: 'A busca na hora nas lojas está fora do ar no momento; a coleta automática segue normal.'});
        return;
      }
      const ap = await aplicarDados(depois, r.dados);
      const final = ap ? ap.dados : depois;
      if (ap) { setDados(ap.dados); setNovos(ap.novos); }
      setAviso({tipo: r.falhas.length ? 'erro' : 'ok', texto: resumoBusca(cat, nomeCat, r.status, final.ultimaAtualizacaoTexto || '', ap ? ap.novos.size : 0),
        detalhe: r.falhas.length ? `Sem resposta nesta vez (mantido o preço anterior): ${r.falhas.join(' · ')}` : undefined});
    } finally { if (relogio) clearInterval(relogio); setAtualizando(false); }
  }, [atualizando, sel, verificarVersao, mostrarDica]);

  return {
    dados, carregado, novos, favs, sel, selecionadoId, setSelecionadoId, produtoSelecionado, expandidos, limite, setLimite, limiteCupons, setLimiteCupons,
    filtros, setFiltros, setFiltroSel, limparFiltros, filtrosG, setFiltrosG, setFiltroSelG, limparFiltrosG, filtrosCupom, setFiltrosCupom,
    cuponsAbertos, setCuponsAbertos, aviso, setAviso, dica, fecharDica, atualizando, atualizar, copiar,
    pcs, jogos, notas, melhorCb, ofertas, destaques, escolheu, prodSel, ctxCupons, escolher, alternarFav, alternarExp, marcarNaoFuncionou,
  };
}

export type EstadoApp = ReturnType<typeof useEstadoApp>;
const Ctx = createContext<EstadoApp | null>(null);
export function ProvedorApp({ children }: { children: ReactNode }) { const v = useEstadoApp(); return <Ctx.Provider value={v}>{children}</Ctx.Provider>; }
export const useApp = () => { const v = useContext(Ctx); if (!v) throw new Error('fora do ProvedorApp'); return v; };
export type { Produto };
