// ==========================================
// 1. CONFIGURAÇÃO DOS BANCOS DE DADOS
// ==========================================
const firebaseConfigAgenda = {
    apiKey: "AIzaSyDSX3Y0ytNL4f3cH1BGSIhqKEBpL9JaEP8",
    authDomain: "processos-c004f.firebaseapp.com",
    databaseURL: "https://processos-c004f-default-rtdb.firebaseio.com",
    projectId: "processos-c004f"
};
const firebaseConfigProcessos = {
    apiKey: "AIzaSyAWbo9MCRjE4776A_DpjJCWHPZap-goJDg",
    authDomain: "processos-gluos.firebaseapp.com",
    databaseURL: "https://processos-gluos-default-rtdb.firebaseio.com",
    projectId: "processos-gluos"
};

firebase.initializeApp(firebaseConfigAgenda);
const dbAgenda = firebase.database();
const auth = firebase.auth();

const appProcessos = firebase.initializeApp(firebaseConfigProcessos, "AppProcessos");
const dbProcessos = appProcessos.database();

let usuarioLogado = null;
let roleLogado = null;
const diasNomes = {1:'Segunda', 2:'Terça', 3:'Quarta', 4:'Quinta', 5:'Sexta'};
const mesesNomes = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// Variáveis para a tela de contribuintes
let listaContribuintesGlobal = [];
let ordemNomeAscendente = true;

// Variáveis para o calendário de bloqueio de datas no modal de serviço
let datasBloqueadasModal = {};
let calBloqAno = new Date().getFullYear();
let calBloqMes = new Date().getMonth();

// ==========================================
// 2. NAVEGAÇÃO E MODAIS
// ==========================================
function nav(screenId) {
    document.querySelectorAll('.screen').forEach(el => el.classList.add('hidden'));
    document.getElementById(screenId).classList.remove('hidden');
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
}

function fecharModal(modalId) { document.getElementById(modalId).classList.add('hidden'); }

window.addEventListener('click', function(e) {
    if (e.target.classList.contains('modal')) e.target.classList.add('hidden');
});

function logout() {
    auth.signOut().then(() => {
        usuarioLogado = null;
        roleLogado = null;
        nav('screen-login-servidor');
    });
}

// ==========================================
// 3. AUTENTICAÇÃO DO SERVIDOR
// ==========================================
async function loginServidor() {
    const email = document.getElementById('login-servidor-nome').value;
    const senha = document.getElementById('login-servidor-senha').value;
    try {
        await auth.signInWithEmailAndPassword(email, senha);
        usuarioLogado = { email, tipo: 'servidor' };
        roleLogado = 'servidor';
        nav('screen-dash-servidor');
        carregarListaDiaria();
    } catch (e) { alert("Erro: " + e.message); }
}

// ==========================================
// 4. LÓGICA DE PROCESSOS E HORÁRIOS
// ==========================================
function normalizarNumeroProcesso(input) {
    let processado = input.trim().replace(/\//g, "-");
    let partes = processado.split("-");
    if (partes.length >= 2 && partes[partes.length - 1].length === 2) {
        partes[partes.length - 1] = "20" + partes[partes.length - 1];
        processado = partes.join("-");
    }
    return processado;
}

// Separa processos tanto por vírgula (,) quanto por ponto e vírgula (;) e busca em paralelo
async function processarListaProcessos(stringProcessos) {
    if (!stringProcessos || !stringProcessos.trim()) return "Nenhum informado";
    
    let inputs = stringProcessos.split(/[,;]+/).map(p => p.trim()).filter(p => p.length > 0);
    if (inputs.length === 0) return "Nenhum informado";

    const promessas = inputs.map(async (p) => {
        let numBusca = normalizarNumeroProcesso(p);
        let numExibicao = numBusca.replace(/-/g, "/");
        try {
            let snap = await dbProcessos.ref('processos/' + numBusca).once('value');
            if (snap.exists()) {
                let d = snap.val();
                return `<strong>${numExibicao}</strong> = ${d.Requerente}, CTM: ${d.CTM}`;
            } else {
                return p;
            }
        } catch (e) {
            return p;
        }
    });

    const resultados = await Promise.all(promessas);
    return resultados.join("<br><br>");
}

async function buscarHorariosLivres(servicoId, dataStr, selectId) {
    const select = document.getElementById(selectId);
    select.innerHTML = "<option value=''>Carregando horários...</option>";
    if (!servicoId || !dataStr) return select.innerHTML = "<option value=''>Preencha serviço e data antes</option>";

    try {
        const snapServico = await dbAgenda.ref('servicos/' + servicoId).once('value');
        const config = (snapServico.val() && snapServico.val().config) ? snapServico.val().config : { dias: {}, horarios: {}, datasBloqueadas: {} };
        const datasBloqueadas = config.datasBloqueadas || {};

        if (datasBloqueadas[dataStr]) {
            select.innerHTML = "<option value=''>Data indisponível (bloqueada)</option>";
            return;
        }

        const snapAgend = await dbAgenda.ref('agendamentos').orderByChild('data').equalTo(dataStr).once('value');
        const ocupados = [];
        if (snapAgend.exists()) {
            snapAgend.forEach(child => { if (child.val().servico === servicoId) ocupados.push(child.val().horario); });
        }

        select.innerHTML = "<option value=''>Selecione um horário...</option>";
        let temLivre = false;

        if (config.horarios) {
            const ativos = Object.keys(config.horarios).filter(h => config.horarios[h]).sort();
            ativos.forEach(hora => {
                if (!ocupados.includes(hora)) {
                    select.innerHTML += `<option value="${hora}">${hora}</option>`;
                    temLivre = true;
                }
            });
        }
        if (!temLivre) select.innerHTML = "<option value=''>Nenhum horário disponível</option>";
    } catch (e) { select.innerHTML = "<option value=''>Erro ao carregar horários</option>"; }
}

function obterDataHojeString() {
    const d = new Date();
    const ano = d.getFullYear();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

async function gerarGridDatasDisponiveis(servicoId, gridContainerId, inputDataId, selectHorarioId) {
    const container = document.getElementById(gridContainerId);
    container.innerHTML = "Carregando datas disponíveis...";

    const snapServico = await dbAgenda.ref('servicos/' + servicoId).once('value');
    const servConfig = (snapServico.val() && snapServico.val().config) ? snapServico.val().config : { dias: {}, horarios: {}, datasBloqueadas: {} };
    const diasPermitidos = servConfig.dias || {};
    const datasBloqueadas = servConfig.datasBloqueadas || {};
    const horariosAtivos = Object.keys(servConfig.horarios || {}).filter(h => servConfig.horarios[h]);
    const totalHorariosServico = horariosAtivos.length;

    const snapAgend = await dbAgenda.ref('agendamentos').orderByChild('servico').equalTo(servicoId).once('value');
    const contagemPorData = {};
    if (snapAgend.exists()) {
        snapAgend.forEach(c => {
            const ag = c.val();
            contagemPorData[ag.data] = (contagemPorData[ag.data] || 0) + 1;
        });
    }

    let buttonsHTML = "";
    const hoje = new Date();

    for (let i = 1; i <= 30; i++) {
        const d = new Date();
        d.setDate(hoje.getDate() + i);

        const diaSemana = d.getDay().toString();
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const dataISO = `${yyyy}-${mm}-${dd}`;
        const dataExibicao = `${dd}/${mm}`;

        const diaSemanaNome = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][d.getDay()];

        const ehFimDeSemana = (diaSemana === "0" || diaSemana === "6");
        const estaBloqueado = !!datasBloqueadas[dataISO];
        const atendeNoDia = !ehFimDeSemana && !!diasPermitidos[diaSemana];
        const ocupados = contagemPorData[dataISO] || 0;
        const estaLotado = totalHorariosServico > 0 && ocupados >= totalHorariosServico;

        const desabilitado = estaBloqueado || !atendeNoDia || estaLotado || totalHorariosServico === 0;
        let motivo = "";
        if (estaBloqueado) motivo = "Indisponível";
        else if (!atendeNoDia) motivo = "Sem atendimento";
        else if (estaLotado) motivo = "Lotado";

        buttonsHTML += `
            <button type="button" class="date-btn date-btn-${gridContainerId}${estaBloqueado ? ' date-btn-bloqueado' : ''}"
                data-date="${dataISO}"
                ${desabilitado ? 'disabled title="' + motivo + '"' : `onclick="selecionarDataGrid('${dataISO}', '${gridContainerId}', '${inputDataId}', '${selectHorarioId}', '${servicoId}')"`}>
                <strong>${diaSemanaNome}</strong>
                <span>${dataExibicao}</span>
                ${desabilitado ? `<small style="font-size:9px;">${motivo}</small>` : ''}
            </button>
        `;
    }

    container.innerHTML = buttonsHTML;
}

function selecionarDataGrid(dataISO, gridContainerId, inputDataId, selectHorarioId, servicoId) {
    document.querySelectorAll(`.date-btn-${gridContainerId}`).forEach(btn => btn.classList.remove('active'));
    const btn = document.querySelector(`.date-btn-${gridContainerId}[data-date="${dataISO}"]`);
    if (btn) btn.classList.add('active');

    document.getElementById(inputDataId).value = dataISO;
    buscarHorariosLivres(servicoId, dataISO, selectHorarioId);
}

// ==========================================
// 5. PAINEL SERVIDOR - LISTA DIÁRIA (CARREGAMENTO RÁPIDO SOB DEMANDA)
// ==========================================
async function carregarListaDiaria() {
    const area = document.getElementById('area-servidor-conteudo');
    const d = new Date();
    const dataAtual = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

    area.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 15px;">
            <h3 style="margin: 0;">
                Agendamentos do Dia
                <input type="date" id="filtro-data" value="${dataAtual}" onchange="renderListaServidor()">
            </h3>
            <button onclick="imprimirRelatorioGeral()" style="background: #2b6cb0; font-weight: bold; display: flex; align-items: center; gap: 6px;">
                🖨️ Imprimir Relatório Geral
            </button>
        </div>
        <div id="tabs-servicos" class="tabs"></div>
        <div id="tabela-container">Carregando abas de serviços...</div>
    `;
    renderListaServidor();
}

async function renderListaServidor() {
    const dataAlvo = document.getElementById('filtro-data').value;
    const tabsContainer = document.getElementById('tabs-servicos');
    const tabelaContainer = document.getElementById('tabela-container');

    tabsContainer.innerHTML = "";
    tabelaContainer.innerHTML = "<p>Preparando serviços do dia...</p>";

    // Busca serviços e agendamentos da data em paralelo (sem processar cada processo ainda)
    const [snapServicos, snapAgend] = await Promise.all([
        dbAgenda.ref('servicos').once('value'),
        dbAgenda.ref('agendamentos').orderByChild('data').equalTo(dataAlvo).once('value')
    ]);

    const mapaServicos = {};
    const ordemServicosIds = [];
    if (snapServicos.exists()) {
        snapServicos.forEach(child => {
            mapaServicos[child.key] = child.val().nome;
            ordemServicosIds.push(child.key);
        });
    }

    const agendamentos = [];
    if (snapAgend.exists()) {
        snapAgend.forEach(child => { agendamentos.push(child.val()); });
    }

    agendamentos.sort((a, b) => a.horario.localeCompare(b.horario));

    const porServico = {
        'todos': agendamentos
    };

    ordemServicosIds.forEach(id => { porServico[id] = []; });

    agendamentos.forEach(a => {
        if (!porServico[a.servico]) porServico[a.servico] = [];
        porServico[a.servico].push(a);
    });

    window.dadosAtuaisTabela = porServico;
    window.mapaServicosAtual = mapaServicos;
    window.abaServicoAtiva = null;

    // Monta as abas dos serviços específicos primeiro para acesso rápido
    let abasHTML = "";
    ordemServicosIds.forEach(srvId => {
        const qtd = (porServico[srvId] || []).length;
        const nomeServico = mapaServicos[srvId];
        abasHTML += `
            <button class="tab" onclick="mudarAba(this, '${srvId}')">
                ${nomeServico} <span class="tab-badge">${qtd}</span>
            </button>
        `;
    });

    // Inclui também serviços que foram removidos mas possuem agendamentos no dia
    Object.keys(porServico).forEach(srvId => {
        if (srvId === 'todos' || ordemServicosIds.includes(srvId)) return;
        const qtd = porServico[srvId].length;
        if (qtd > 0) {
            abasHTML += `
                <button class="tab" onclick="mudarAba(this, '${srvId}')">
                    Serviço Removido <span class="tab-badge">${qtd}</span>
                </button>
            `;
        }
    });

    // Botão 'Todos' ao final com o total geral
    abasHTML += `
        <button class="tab" onclick="mudarAba(this, 'todos')">
            Todos <span class="tab-badge">${agendamentos.length}</span>
        </button>
    `;

    tabsContainer.innerHTML = abasHTML;

    if (agendamentos.length === 0) {
        tabelaContainer.innerHTML = `<div class="aviso-selecao-aba">Nenhum agendamento registrado para esta data.</div>`;
    } else {
        tabelaContainer.innerHTML = `
            <div class="aviso-selecao-aba">
                👆 <strong>Selecione um serviço acima</strong> para carregar rapidamente os agendamentos dele, ou clique em <strong>Todos</strong> para carregar a lista completa do dia.
            </div>
        `;
    }
}

function mudarAba(btn, servicoId) {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    if (btn) btn.classList.add('active');
    window.abaServicoAtiva = servicoId;
    renderTabelaAba(servicoId);
}

async function renderTabelaAba(servicoId) {
    const dados = (window.dadosAtuaisTabela && window.dadosAtuaisTabela[servicoId]) ? window.dadosAtuaisTabela[servicoId] : [];
    const container = document.getElementById('tabela-container');
    const ehAbaTodos = (servicoId === 'todos');
    const mapa = window.mapaServicosAtual || {};

    if (dados.length === 0) {
        container.innerHTML = `<p style="padding: 15px; color: #666;">Nenhum agendamento para este serviço nesta data.</p>`;
        return;
    }

    container.innerHTML = `<p style="padding: 15px; font-weight: bold; color: var(--primary);">Carregando processos do serviço selecionado...</p>`;

    // Busca os processos de todos os agendamentos da aba selecionada em paralelo
    const textosProcessos = await Promise.all(dados.map(a => processarListaProcessos(a.processos)));

    let html = `<table><tr>`;
    if (!ehAbaTodos) {
        html += `<th style="width: 60px; text-align: center;" title="Aguardando / Atendido">Status</th>`;
    }
    html += `<th class="col-horario">Horário</th><th class="col-contribuinte">Contribuinte</th>`;

    if (ehAbaTodos) {
        html += `<th class="col-contribuinte">Serviço</th>`;
    }
    html += `<th class="col-processos">Nº Processos (Expandido)</th>`;
    html += `<th style="width: 80px; text-align: center;" class="no-print">Editar</th></tr>`;

    for (let i = 0; i < dados.length; i++) {
        const a = dados[i];
        const textoProcessos = textosProcessos[i];
        const isAguardando = a.aguardando && !a.concluido;
        const isConcluido = a.concluido;

        let classLinha = '';
        if (isConcluido) classLinha = 'linha-concluida';
        else if (isAguardando) classLinha = 'linha-aguardando';

        const procEscapado = (a.processos || '').replace(/'/g, "\\'");

        html += `<tr class="${classLinha}">`;

        if (!ehAbaTodos) {
            const checkedAguardando = isAguardando ? 'checked' : '';
            const checkedConcluido = isConcluido ? 'checked' : '';

            html += `<td style="text-align: center; white-space: nowrap;">
                <input type="checkbox" title="Aguardando" style="width: 18px; height: 18px; cursor: pointer; margin-right: 5px; accent-color: #9f7aea;" ${checkedAguardando} onchange="mudarStatus('${a.id}', 'aguardando', this.checked, '${servicoId}')">
                <input type="checkbox" title="Atendido" style="width: 18px; height: 18px; cursor: pointer; accent-color: #48bb78;" ${checkedConcluido} onchange="mudarStatus('${a.id}', 'concluido', this.checked, '${servicoId}')">
            </td>`;
        }

        html += `<td>${a.horario}</td><td>${a.contribuinteNome}</td>`;
        if (ehAbaTodos) {
            html += `<td><strong>${mapa[a.servico] || '--'}</strong></td>`;
        }
        html += `<td>${textoProcessos}</td>`;
        html += `<td style="text-align: center;" class="no-print">
            <button class="btn-editar-processo" style="margin:0;" title="Editar Nº dos Processos" onclick="abrirModalEditarProcessosListaDiaria('${a.id}', '${procEscapado}', '${servicoId}')">✏️</button>
        </td></tr>`;
    }
    html += `</table>`;
    container.innerHTML = html;
}

function abrirModalEditarProcessosListaDiaria(agendamentoId, processosAtuais, servicoId) {
    document.getElementById('edit-agend-id').value = agendamentoId;
    document.getElementById('edit-agend-uid').value = '';
    document.getElementById('edit-agend-nome').value = '';
    document.getElementById('edit-agend-cpf').value = '';
    document.getElementById('edit-agend-origem').value = 'lista_diaria';
    document.getElementById('edit-agend-servico-aba').value = servicoId;
    document.getElementById('edit-agend-processos').value = processosAtuais || '';
    document.getElementById('modal-editar-processos-agendamento').classList.remove('hidden');
}

// Lógica de exclusividade entre Aguardando e Concluído
async function mudarStatus(agendamentoId, tipo, isChecked, servicoId) {
    try {
        let updates = {};

        if (tipo === 'aguardando') {
            updates.aguardando = isChecked;
            if (isChecked) updates.concluido = false;
        } else if (tipo === 'concluido') {
            updates.concluido = isChecked;
            if (isChecked) updates.aguardando = false;
        }

        await dbAgenda.ref('agendamentos/' + agendamentoId).update(updates);

        // Atualiza a visualização local
        Object.keys(window.dadosAtuaisTabela).forEach(key => {
            let agend = window.dadosAtuaisTabela[key].find(item => item.id === agendamentoId);
            if(agend) {
                if (tipo === 'aguardando') {
                    agend.aguardando = isChecked;
                    if (isChecked) agend.concluido = false;
                }
                if (tipo === 'concluido') {
                    agend.concluido = isChecked;
                    if (isChecked) agend.aguardando = false;
                }
            }
        });

        renderTabelaAba(servicoId);
    } catch (e) {
        alert("Erro ao atualizar status do agendamento: " + e.message);
        renderTabelaAba(servicoId);
    }
}

// ==============================================================
// FUNÇÃO DE IMPRESSÃO: RELATÓRIO GERAL (APENAS COM AGENDAMENTOS)
// ==============================================================
async function imprimirRelatorioGeral() {
    const dataAlvo = document.getElementById('filtro-data').value;
    const dataPtBr = dataAlvo.split('-').reverse().join('/');
    const container = document.getElementById('tabela-container');

    container.innerHTML = `<p style="padding: 20px; font-weight: bold;">Gerando relatório completo para impressão...</p>`;

    const snapServicos = await dbAgenda.ref('servicos').once('value');
    const servicosCadastrados = [];
    if (snapServicos.exists()) {
        snapServicos.forEach(c => {
            servicosCadastrados.push({
                id: c.key,
                nome: c.val().nome
            });
        });
    }

    const snapAgend = await dbAgenda.ref('agendamentos').orderByChild('data').equalTo(dataAlvo).once('value');
    const todosAgendamentos = [];
    if (snapAgend.exists()) {
        snapAgend.forEach(c => {
            todosAgendamentos.push(c.val());
        });
    }

    if (todosAgendamentos.length === 0) {
        alert("Não há nenhum agendamento registrado nesta data para impressão!");
        renderListaServidor();
        return;
    }

    let htmlFinal = `
        <div class="no-print" style="margin-bottom: 20px; display: flex; gap: 10px;">
            <button onclick="window.print()" style="background: #38a169; font-weight: bold;">Confirmar Impressão</button>
            <button onclick="renderListaServidor()" class="btn-secondary">Voltar à Lista Diária</button>
        </div>
        <div id="area-relatorio-impressao">
    `;

    let totalServicosComAtendimento = 0;

    for (const serv of servicosCadastrados) {
        const agendamentosDoServico = todosAgendamentos.filter(a =>
            a.servico === serv.id || a.servico === serv.nome || a.servicoNome === serv.nome
        );

        if (agendamentosDoServico.length === 0) {
            continue;
        }

        totalServicosComAtendimento++;

        agendamentosDoServico.sort((a, b) => a.horario.localeCompare(b.horario));

        htmlFinal += `
            <div class="bloco-servico-impressao">
                <div class="cabecalho-servico-impressao">
                    <h3>${serv.nome}</h3>
                    <span>Data: ${dataPtBr}</span>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th class="col-horario">Horário</th>
                            <th class="col-contribuinte">Contribuinte</th>
                            <th class="col-processos">Nº Processos (Expandido)</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        const textosProcessos = await Promise.all(agendamentosDoServico.map(a => processarListaProcessos(a.processos)));

        for (let i = 0; i < agendamentosDoServico.length; i++) {
            const a = agendamentosDoServico[i];
            const textoProcessos = textosProcessos[i];
            htmlFinal += `
                <tr>
                    <td class="col-horario"><strong>${a.horario}</strong></td>
                    <td class="col-contribuinte">${a.contribuinteNome || 'Não informado'}</td>
                    <td class="col-processos">${textoProcessos}</td>
                </tr>
            `;
        }

        htmlFinal += `
                    </tbody>
                </table>
            </div>
        `;
    }

    if (totalServicosComAtendimento === 0) {
        alert("Nenhum agendamento vinculado aos serviços cadastrados nesta data.");
        renderListaServidor();
        return;
    }

    htmlFinal += `</div>`;
    container.innerHTML = htmlFinal;

    setTimeout(() => {
        window.print();
    }, 400);
}

// ==========================================
// 6. PAINEL SERVIDOR - CONTRIBUINTES & MURAL DE AVISOS (SALVO NO BANCO)
// ==========================================
async function abrirPesquisa() {
    const area = document.getElementById('area-servidor-conteudo');
    area.innerHTML = `
        <div class="mural-avisos">
            <div class="mural-avisos-header">
                <div class="mural-avisos-titulo">ATENÇÃO</div>
                <button class="btn-editar-mural" onclick="abrirModalEditarMural()">✏️ Editar Avisos</button>
            </div>
            <div id="mural-avisos-conteudo">
                <p>Carregando avisos...</p>
            </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; margin-bottom:15px; gap:10px;">
            <h3 style="margin:0;">Gestão de Contribuintes</h3>
            <button onclick="abrirModalCadastroContribuinteServidor()" style="background:#48bb78;">+ Cadastrar Novo Contribuinte</button>
        </div>

        <div style="display:flex; gap:10px; margin-bottom: 20px;">
            <input type="text" id="pesq-termo" placeholder="Pesquisar por Nome ou CPF..." oninput="filtrarListaContribuintes()" style="flex:1;">
        </div>

        <div id="container-tabela-contribuintes">Carregando contribuintes...</div>
    `;

    carregarMuralAvisos();
    await carregarTodosContribuintes();
}

async function carregarMuralAvisos() {
    const container = document.getElementById('mural-avisos-conteudo');
    if (!container) return;

    try {
        const snap = await dbAgenda.ref('configuracoes/muralAvisos').once('value');
        let texto = "Thais está de Férias";
        if (snap.exists() && snap.val().texto !== undefined) {
            texto = snap.val().texto;
        }
        window.textoMuralAtual = texto;

        if (!texto.trim()) {
            container.innerHTML = `<p style="font-weight:normal; font-size:14px; opacity:0.8;">Nenhum aviso no momento.</p>`;
        } else {
            const linhas = texto.split('\n').map(l => l.trim()).filter(l => l.length > 0);
            container.innerHTML = linhas.map(linha => `<p>${linha}</p>`).join('');
        }
    } catch (e) {
        container.innerHTML = `<p>Erro ao carregar mural.</p>`;
    }
}

function abrirModalEditarMural() {
    document.getElementById('texto-mural-avisos').value = window.textoMuralAtual !== undefined ? window.textoMuralAtual : "Thais está de Férias";
    document.getElementById('modal-editar-mural').classList.remove('hidden');
}

async function salvarMuralAvisos() {
    const novoTexto = document.getElementById('texto-mural-avisos').value;
    try {
        await dbAgenda.ref('configuracoes/muralAvisos').set({
            texto: novoTexto,
            atualizadoEm: new Date().toISOString()
        });
        fecharModal('modal-editar-mural');
        await carregarMuralAvisos();
        alert("Mural de avisos atualizado para todos os usuários!");
    } catch (e) {
        alert("Erro ao salvar mural de avisos: " + e.message);
    }
}

async function carregarTodosContribuintes() {
    try {
        const snap = await dbAgenda.ref('usuarios').once('value');
        listaContribuintesGlobal = [];

        if (snap.exists()) {
            snap.forEach(child => {
                const u = child.val();
                if (!u.tipo || u.tipo === 'contribuinte') {
                    listaContribuintesGlobal.push({
                        uid: child.key,
                        nome: u.nome || "Sem Nome",
                        cpf: u.cpf || "Sem CPF",
                        telefone: u.telefone || "--"
                    });
                }
            });
        }
        filtrarListaContribuintes();
    } catch (e) {
        document.getElementById('container-tabela-contribuintes').innerHTML = `<p>Erro ao carregar lista: ${e.message}</p>`;
    }
}

function alternarOrdenacaoNome() {
    ordemNomeAscendente = !ordemNomeAscendente;
    filtrarListaContribuintes();
}

function filtrarListaContribuintes() {
    const inputPesq = document.getElementById('pesq-termo');
    const termo = (inputPesq ? inputPesq.value : '').trim().toLowerCase();
    const termoNum = termo.replace(/\D/g, '');

    let filtrados = listaContribuintesGlobal.filter(c => {
        const nomeMatch = c.nome.toLowerCase().includes(termo);
        const cpfLimpo = c.cpf ? c.cpf.replace(/\D/g, '') : '';
        const cpfMatch = termoNum ? cpfLimpo.includes(termoNum) : false;
        return nomeMatch || cpfMatch;
    });

    filtrados.sort((a, b) => {
        const comp = a.nome.localeCompare(b.nome);
        return ordemNomeAscendente ? comp : -comp;
    });

    renderTabelaContribuintes(filtrados);
}

function renderTabelaContribuintes(lista) {
    const container = document.getElementById('container-tabela-contribuintes');
    if (!container) return;

    if (lista.length === 0) {
        container.innerHTML = "<p>Nenhum contribuinte encontrado.</p>";
        return;
    }

    const iconeOrdem = ordemNomeAscendente ? "▲ (A-Z)" : "▼ (Z-A)";

    let html = `
        <table>
            <thead>
                <tr>
                    <th style="cursor:pointer;" onclick="alternarOrdenacaoNome()" title="Clique para ordenar">
                        Nome Completo <span style="font-size:12px; color:var(--primary); font-weight:bold;">${iconeOrdem}</span>
                    </th>
                    <th>CPF</th>
                    <th class="col-acoes">Ações</th>
                </tr>
            </thead>
            <tbody>
    `;

    lista.forEach(c => {
        const cNomeEscapado = c.nome.replace(/'/g, "\\'");
        const cCpfEscapado = c.cpf.replace(/'/g, "\\'");
        const cTelEscapado = (c.telefone || '').replace(/'/g, "\\'");

        html += `
            <tr>
                <td><strong>${c.nome}</strong></td>
                <td>${c.cpf}</td>
                <td class="col-acoes">
                    <div class="btn-acoes-contribuinte">
                        <button class="btn-add-agendamento" title="Novo Agendamento" onclick="abrirNovoAgendamentoServidor('${c.uid}', '${cNomeEscapado}', '${cCpfEscapado}')">+</button>
                        <button class="btn-del-agendamento" title="Ver / Excluir Agendamentos" onclick="abrirGerenciarAgendamentosContribuinte('${c.uid}', '${cNomeEscapado}', '${cCpfEscapado}')">-</button>
                        <button class="btn-edit-contribuinte" title="Editar Contribuinte" onclick="abrirModalEditarContribuinte('${c.uid}', '${cNomeEscapado}', '${cCpfEscapado}', '${cTelEscapado}')">✏️</button>
                    </div>
                </td>
            </tr>
        `;
    });

    html += `</tbody></table>`;
    container.innerHTML = html;
}

// ==========================================
// EDIÇÃO DE CONTRIBUINTE
// ==========================================
function abrirModalEditarContribuinte(uid, nome, cpf, telefone) {
    document.getElementById('edit-contrib-uid').value = uid;
    document.getElementById('edit-contrib-cpf-antigo').value = cpf;
    document.getElementById('edit-contrib-nome').value = nome || '';
    document.getElementById('edit-contrib-cpf').value = cpf || '';
    document.getElementById('edit-contrib-telefone').value = telefone === '--' ? '' : telefone;
    document.getElementById('modal-editar-contribuinte').classList.remove('hidden');
}

async function salvarEdicaoContribuinte() {
    const uid = document.getElementById('edit-contrib-uid').value;
    const cpfAntigo = document.getElementById('edit-contrib-cpf-antigo').value.replace(/\D/g, '');
    const nome = document.getElementById('edit-contrib-nome').value.trim();
    const cpf = document.getElementById('edit-contrib-cpf').value.trim();
    const telefone = document.getElementById('edit-contrib-telefone').value.trim();

    if (!nome || !cpf) return alert("Preencha Nome e CPF!");

    const novoCpfLimpo = cpf.replace(/\D/g, '');

    try {
        await dbAgenda.ref('usuarios/' + uid).update({
            nome,
            cpf,
            telefone
        });

        if (cpfAntigo && cpfAntigo !== novoCpfLimpo) {
            const snapCpf = await dbAgenda.ref('cpf_emails/' + cpfAntigo).once('value');
            if (snapCpf.exists()) {
                const emailVinculado = snapCpf.val().email;
                await dbAgenda.ref('cpf_emails/' + novoCpfLimpo).set({ email: emailVinculado });
                await dbAgenda.ref('cpf_emails/' + cpfAntigo).remove();
            }
        }

        const snapAgends = await dbAgenda.ref('agendamentos').orderByChild('contribuinteId').equalTo(uid).once('value');
        if (snapAgends.exists()) {
            const updates = {};
            snapAgends.forEach(child => {
                updates[`agendamentos/${child.key}/contribuinteNome`] = nome;
                updates[`agendamentos/${child.key}/contribuinteCpf`] = cpf;
            });
            await dbAgenda.ref().update(updates);
        }

        alert("Dados do contribuinte atualizados!");
        fecharModal('modal-editar-contribuinte');
        await carregarTodosContribuintes();
    } catch (e) {
        alert("Erro ao atualizar contribuinte: " + e.message);
    }
}

// ==========================================
// GERENCIAMENTO E EDIÇÃO DE AGENDAMENTOS
// ==========================================
async function abrirGerenciarAgendamentosContribuinte(uid, nome, cpf) {
    document.getElementById('modal-gerenciar-agendamentos-contribuinte').classList.remove('hidden');
    document.getElementById('modal-gerenc-nome-display').innerText = `Contribuinte: ${nome} | CPF: ${cpf}`;
    const container = document.getElementById('conteudo-gerenciar-agendamentos');
    container.innerHTML = "Carregando agendamentos...";

    try {
        const hojeISO = obterDataHojeString();
        const snap = await dbAgenda.ref('agendamentos').orderByChild('contribuinteId').equalTo(uid).once('value');
        const snapServicos = await dbAgenda.ref('servicos').once('value');
        const mapaServicos = {};
        if (snapServicos.exists()) snapServicos.forEach(s => { mapaServicos[s.key] = s.val().nome; });

        let agendamentos = [];
        if (snap.exists()) {
            snap.forEach(c => {
                const a = c.val();
                if (a.contribuinteId === uid) {
                    agendamentos.push(a);
                }
            });
        }

        agendamentos.sort((a, b) => {
            const dateA = new Date(`${a.data}T${a.horario}`);
            const dateB = new Date(`${b.data}T${b.horario}`);
            return dateA - dateB;
        });

        if (agendamentos.length === 0) {
            container.innerHTML = "<p>Nenhum agendamento encontrado para este contribuinte.</p>";
            return;
        }

        let html = `
            <table style="margin-top:10px;">
                <thead>
                    <tr>
                        <th>Serviço</th>
                        <th>Data</th>
                        <th>Horário</th>
                        <th>Processos</th>
                        <th style="text-align:center; min-width: 140px;">Ações</th>
                    </tr>
                </thead>
                <tbody>
        `;

        agendamentos.forEach(a => {
            const dataPtBr = a.data.split('-').reverse().join('/');
            const servNome = mapaServicos[a.servico] || "Serviço Removido";
            const ehFuturoOuHoje = a.data >= hojeISO;
            const procEscapado = (a.processos || '').replace(/'/g, "\\'");
            const nomeEscapado = nome.replace(/'/g, "\\'");
            const cpfEscapado = cpf.replace(/'/g, "\\'");

            html += `
                <tr>
                    <td>${servNome}</td>
                    <td>${dataPtBr}</td>
                    <td>${a.horario}</td>
                    <td><small>${a.processos || 'Nenhum'}</small></td>
                    <td style="text-align:center;">
                        ${ehFuturoOuHoje
                            ? `<button class="btn-editar-processo" title="Editar Processos" onclick="abrirModalEditarProcessos('${a.id}', '${procEscapado}', '${uid}', '${nomeEscapado}', '${cpfEscapado}')">✏️</button>
                               <button class="btn-excluir-item" title="Excluir" onclick="excluirAgendamentoServidor('${a.id}', '${uid}', '${nomeEscapado}', '${cpfEscapado}')">Excluir</button>`
                            : `<span style="color:#a0aec0; font-size:12px;">Finalizado</span>`
                        }
                    </td>
                </tr>
            `;
        });

        html += `</tbody></table>`;
        container.innerHTML = html;
    } catch (e) {
        container.innerHTML = `<p>Erro ao carregar agendamentos: ${e.message}</p>`;
    }
}

function abrirModalEditarProcessos(agendamentoId, processosAtuais, uid, nome, cpf) {
    document.getElementById('edit-agend-id').value = agendamentoId;
    document.getElementById('edit-agend-uid').value = uid;
    document.getElementById('edit-agend-nome').value = nome;
    document.getElementById('edit-agend-cpf').value = cpf;
    document.getElementById('edit-agend-origem').value = 'contribuintes';
    document.getElementById('edit-agend-servico-aba').value = '';
    document.getElementById('edit-agend-processos').value = processosAtuais || '';
    document.getElementById('modal-editar-processos-agendamento').classList.remove('hidden');
}

async function salvarEdicaoProcessos() {
    const agendamentoId = document.getElementById('edit-agend-id').value;
    const uid = document.getElementById('edit-agend-uid').value;
    const nome = document.getElementById('edit-agend-nome').value;
    const cpf = document.getElementById('edit-agend-cpf').value;
    const origem = document.getElementById('edit-agend-origem').value;
    const servicoAba = document.getElementById('edit-agend-servico-aba').value;
    const novosProcessos = document.getElementById('edit-agend-processos').value.trim();

    try {
        await dbAgenda.ref('agendamentos/' + agendamentoId).update({
            processos: novosProcessos
        });

        fecharModal('modal-editar-processos-agendamento');

        if (origem === 'lista_diaria') {
            // Atualiza o cache local da lista diária e re-renderiza a aba aberta
            if (window.dadosAtuaisTabela) {
                Object.keys(window.dadosAtuaisTabela).forEach(key => {
                    let item = window.dadosAtuaisTabela[key].find(a => a.id === agendamentoId);
                    if (item) item.processos = novosProcessos;
                });
            }
            renderTabelaAba(servicoAba || window.abaServicoAtiva || 'todos');
        } else {
            alert("Processos atualizados com sucesso!");
            abrirGerenciarAgendamentosContribuinte(uid, nome, cpf);
        }
    } catch (e) {
        alert("Erro ao atualizar processos: " + e.message);
    }
}

async function excluirAgendamentoServidor(agendamentoId, uid, nome, cpf) {
    if (confirm("Tem certeza que deseja excluir este agendamento?")) {
        try {
            await dbAgenda.ref('agendamentos/' + agendamentoId).remove();
            alert("Agendamento excluído com sucesso!");
            abrirGerenciarAgendamentosContribuinte(uid, nome, cpf);
        } catch (e) {
            alert("Erro ao excluir agendamento: " + e.message);
        }
    }
}

function abrirModalCadastroContribuinteServidor() {
    document.getElementById('serv-cad-nome').value = '';
    document.getElementById('serv-cad-cpf').value = '';
    document.getElementById('serv-cad-telefone').value = '';
    document.getElementById('modal-cadastrar-contribuinte-servidor').classList.remove('hidden');
}

async function salvarNovoContribuinteServidor() {
    const nome = document.getElementById('serv-cad-nome').value.trim();
    const cpf = document.getElementById('serv-cad-cpf').value.trim();
    const telefone = document.getElementById('serv-cad-telefone').value.trim();

    if (!nome || !cpf) {
        return alert("Preencha pelo menos o Nome e o CPF!");
    }

    const cpfNumeros = cpf.replace(/\D/g, '');
    const emailGerado = `${cpfNumeros}@agendamento.local`;

    try {
        const uid = "contribuinte_" + Date.now();
        await dbAgenda.ref('usuarios/' + uid).set({
            nome,
            cpf,
            telefone,
            email: emailGerado,
            tipo: 'contribuinte'
        });
        await dbAgenda.ref('cpf_emails/' + cpfNumeros).set({ email: emailGerado });

        alert("Contribuinte cadastrado com sucesso!");
        fecharModal('modal-cadastrar-contribuinte-servidor');
        await carregarTodosContribuintes();
    } catch (e) {
        alert("Erro ao cadastrar contribuinte: " + e.message);
    }
}

async function abrirNovoAgendamentoServidor(uid, nome, cpf) {
    document.getElementById('modal-agendar-servidor').classList.remove('hidden');
    document.getElementById('modal-nas-nome-display').innerText = `Contribuinte: ${nome} | CPF: ${cpf}`;
    document.getElementById('nas-uid').value = uid;
    document.getElementById('nas-nome').value = nome;
    document.getElementById('nas-cpf').value = cpf;
    document.getElementById('nas-processos').value = '';
    document.getElementById('nas-data').value = '';
    document.getElementById('nas-horario').innerHTML = "<option value=''>Selecione uma data acima</option>";
    document.getElementById('nas-info-dias').innerText = '';

    const snap = await dbAgenda.ref('servicos').once('value');
    let selectHTML = `<select id="nas-servico" onchange="atualizarDiasNas()"><option value="">Selecione um Serviço...</option>`;
    if (snap.exists()) snap.forEach(child => { selectHTML += `<option value="${child.key}">${child.val().nome}</option>`; });
    selectHTML += `</select>`;
    document.getElementById('nas-servico-container').innerHTML = selectHTML;

    document.getElementById('nas-datas-grid').innerHTML = `<p style="color:#666; font-size:13px;">Selecione um serviço primeiro.</p>`;
}

async function atualizarDiasNas() {
    const sId = document.getElementById('nas-servico').value;
    const info = document.getElementById('nas-info-dias');
    const grid = document.getElementById('nas-datas-grid');
    document.getElementById('nas-data').value = '';
    document.getElementById('nas-horario').innerHTML = "<option value=''>Selecione uma data acima</option>";

    if(!sId) {
        info.innerText = "";
        grid.innerHTML = `<p style="color:#666; font-size:13px;">Selecione um serviço primeiro.</p>`;
        return;
    }

    const snap = await dbAgenda.ref('servicos/' + sId + '/config/dias').once('value');
    const configDias = snap.val() || {};

    const ativos = Object.keys(configDias).filter(k => configDias[k]).map(k => diasNomes[k]);
    info.innerText = ativos.length ? "Dias de atendimento: " + ativos.join(', ') : "Serviço sem dias configurados.";

    await gerarGridDatasDisponiveis(sId, 'nas-datas-grid', 'nas-data', 'nas-horario');
}

async function salvarAgendamentoNas() {
    const servico = document.getElementById('nas-servico').value;
    const data = document.getElementById('nas-data').value;
    const horario = document.getElementById('nas-horario').value;
    const processos = document.getElementById('nas-processos').value;

    if(!servico || !data || !horario) return alert("Preencha todos os campos obrigatórios (Serviço, Data e Horário)!");

    const snapBloq = await dbAgenda.ref(`servicos/${servico}/config/datasBloqueadas/${data}`).once('value');
    if (snapBloq.exists() && snapBloq.val() === true) {
        return alert("Esta data está bloqueada para agendamentos neste serviço!");
    }

    const id = Date.now().toString();
    await dbAgenda.ref('agendamentos/' + id).set({
        id,
        contribuinteId: document.getElementById('nas-uid').value,
        contribuinteNome: document.getElementById('nas-nome').value,
        contribuinteCpf: document.getElementById('nas-cpf').value,
        servico,
        data,
        horario,
        processos,
        concluido: false,
        aguardando: false
    });

    alert("Agendamento Confirmado com sucesso!");
    fecharModal('modal-agendar-servidor');
}

// ==========================================
// 7. PAINEL SERVIDOR - CALENDÁRIO SEMANAL
// ==========================================
async function abrirCalendario(dataStr = null) {
    const area = document.getElementById('area-servidor-conteudo');

    let baseDate;
    if (dataStr) {
        const [y, m, d] = dataStr.split('-');
        baseDate = new Date(y, m - 1, d);
    } else {
        baseDate = new Date();
        baseDate.setHours(0,0,0,0);
    }

    const diaDaSemana = baseDate.getDay();
    const distSegunda = diaDaSemana === 0 ? -6 : 1 - diaDaSemana;
    const segundaFeira = new Date(baseDate);
    segundaFeira.setDate(baseDate.getDate() + distSegunda);

    const inputDataVal = baseDate.getFullYear() + '-' + String(baseDate.getMonth() + 1).padStart(2, '0') + '-' + String(baseDate.getDate()).padStart(2, '0');

    let htmlCabecalho = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; margin-bottom:10px;">
            <h3 style="margin:0;">Calendário Semanal</h3>
            <div style="background:#f4f7f6; padding:10px; border-radius:5px; border:1px solid #ddd;">
                <label style="font-weight:bold; margin-right:10px;">Ir para a semana do dia:</label>
                <input type="date" value="${inputDataVal}" onchange="abrirCalendario(this.value)" style="padding:5px; border:1px solid #ccc;">
            </div>
        </div>
    `;

    const datasDaSemana = [];
    const labelsDias = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'];
    let gridHTML = `<div class="calendario-grid">`;

    for(let i = 0; i < 5; i++) {
        let dataDia = new Date(segundaFeira);
        dataDia.setDate(segundaFeira.getDate() + i);

        let dAno = dataDia.getFullYear();
        let dMes = String(dataDia.getMonth()+1).padStart(2,'0');
        let dDia = String(dataDia.getDate()).padStart(2,'0');
        let dataISO = `${dAno}-${dMes}-${dDia}`;

        datasDaSemana.push(dataISO);
        let dataPtBr = `${dDia}/${dMes}/${dAno}`;

        gridHTML += `
            <div class="dia-semana">
                <h4>${labelsDias[i]}<br><small>${dataPtBr}</small></h4>
                <div class="slots-container" id="coluna-${dataISO}">Carregando...</div>
            </div>
        `;
    }
    gridHTML += `</div>`;
    area.innerHTML = htmlCabecalho + gridHTML;

    const snapServ = await dbAgenda.ref('servicos').once('value');
    const mapaServicos = {};
    if(snapServ.exists()) snapServ.forEach(c => { mapaServicos[c.key] = c.val().nome; });

    window.agendamentosCalendarioCache = {};

    for (let data of datasDaSemana) {
        const snap = await dbAgenda.ref('agendamentos').orderByChild('data').equalTo(data).once('value');
        let agendDia = [];

        if (snap.exists()) {
            snap.forEach(child => {
                agendDia.push(child.val());
                window.agendamentosCalendarioCache[child.key] = child.val();
            });
        }
        agendDia.sort((a, b) => a.horario.localeCompare(b.horario));

        const coluna = document.getElementById(`coluna-${data}`);
        if(agendDia.length === 0) {
            coluna.innerHTML = "<p style='font-size:12px; text-align:center; color:#999;'>Sem agendamentos</p>";
        } else {
            coluna.innerHTML = "";
            agendDia.forEach(a => {
                let primeiroNome = a.contribuinteNome.split(' ')[0];
                let srvNome = mapaServicos[a.servico] || '--';

                let statusClass = 'pendente';
                if (a.concluido) statusClass = 'concluido';
                else if (a.aguardando) statusClass = 'aguardando';

                coluna.innerHTML += `
                    <div class="horario-slot ${statusClass}" onclick="abrirDetalhesCalendario('${a.id}', '${srvNome}')">
                        <strong>${a.horario}</strong> - ${primeiroNome} <span style="font-size:11px; opacity:0.85;">(${srvNome})</span>
                    </div>
                `;
            });
        }
    }
}

async function abrirDetalhesCalendario(id, servicoNome) {
    const agend = window.agendamentosCalendarioCache[id];
    if(!agend) return;
    document.getElementById('det-data').innerText = agend.data.split('-').reverse().join('/');
    document.getElementById('det-hora').innerText = agend.horario;
    document.getElementById('det-serv').innerText = servicoNome;
    document.getElementById('det-nome').innerText = `${agend.contribuinteNome} (CPF: ${agend.contribuinteCpf})`;
    document.getElementById('det-proc').innerHTML = "Buscando dados...";
    document.getElementById('modal-detalhes-agendamento').classList.remove('hidden');

    const procTratados = await processarListaProcessos(agend.processos);
    document.getElementById('det-proc').innerHTML = procTratados;
}

// ==========================================
// 8. PAINEL SERVIDOR - CADASTRO DE SERVIÇOS
// ==========================================
function abrirCadastroServicos() {
    document.getElementById('area-servidor-conteudo').innerHTML = `
        <h3>Cadastro de Serviços</h3>
        <div style="display:flex; gap:10px; margin-bottom: 20px;">
            <input type="text" id="novo-servico-nome" placeholder="Nome do Serviço">
            <button onclick="salvarNovoServico()">Adicionar</button>
        </div>
        <h4>Serviços Cadastrados</h4>
        <ul id="lista-de-servicos" class="lista-servicos"><li>Carregando...</li></ul>
    `;
    carregarListaServicos();
}

async function salvarNovoServico() {
    const nome = document.getElementById('novo-servico-nome').value;
    if(!nome) return;
    const key = dbAgenda.ref('servicos').push().key;
    await dbAgenda.ref('servicos/' + key).set({ nome });
    document.getElementById('novo-servico-nome').value = '';
    carregarListaServicos();
}

async function excluirServico(id) {
    if(confirm('Tem certeza que deseja excluir este serviço?')) {
        await dbAgenda.ref('servicos/' + id).remove();
        carregarListaServicos();
    }
}

async function carregarListaServicos() {
    const snap = await dbAgenda.ref('servicos').once('value');
    const ul = document.getElementById('lista-de-servicos');
    ul.innerHTML = "";
    if(!snap.exists()) { ul.innerHTML = "<li>Nenhum serviço.</li>"; return; }

    snap.forEach(child => {
        ul.innerHTML += `
            <li>
                <span>${child.val().nome}</span>
                <div>
                    <button class="btn-editar" onclick="abrirModalServico('${child.key}', '${child.val().nome}')">Editar Horários</button>
                    <button class="btn-secundary" onclick="excluirServico('${child.key}')" style="background:#e53e3e; margin-left: 5px;">Excluir</button>
                </div>
            </li>
        `;
    });
}

async function abrirModalServico(id, nome) {
    document.getElementById('modal-servico-titulo').innerText = `Configurar: ${nome}`;
    document.getElementById('modal-servico-id').value = id;
    document.getElementById('modal-editar-servico').classList.remove('hidden');

    const snap = await dbAgenda.ref(`servicos/${id}/config`).once('value');
    const conf = snap.exists() ? snap.val() : { dias: {}, horarios: {}, datasBloqueadas: {} };

    let diasHTML = "";
    for (let i = 1; i <= 5; i++) {
        diasHTML += `<label class="checkbox-item"><input type="checkbox" class="chk-dia" value="${i}" ${conf.dias && conf.dias[i]?'checked':''}> ${diasNomes[i]}</label>`;
    }
    document.getElementById('modal-dias-container').innerHTML = diasHTML;

    let horasHTML = "";
    for (let h = 12; h <= 16; h++) {
        for (let m = 0; m < 60; m += 10) {
            if (h === 16 && m > 40) continue;
            let hStr = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
            horasHTML += `<label class="checkbox-item"><input type="checkbox" class="chk-hora" value="${hStr}" ${conf.horarios && conf.horarios[hStr]?'checked':''}> ${hStr}</label>`;
        }
    }
    document.getElementById('modal-horarios-container').innerHTML = horasHTML;

    // Inicializa o calendário de datas bloqueadas
    datasBloqueadasModal = {};
    if (conf.datasBloqueadas) {
        Object.keys(conf.datasBloqueadas).forEach(dataISO => {
            if (conf.datasBloqueadas[dataISO]) {
                datasBloqueadasModal[dataISO] = true;
            }
        });
    }

    const hoje = new Date();
    calBloqAno = hoje.getFullYear();
    calBloqMes = hoje.getMonth();
    document.getElementById('bloq-periodo-inicio').value = '';
    document.getElementById('bloq-periodo-fim').value = '';

    atualizarSelectsMesAnoBloqueio();
    renderCalendarioBloqueio();
    renderResumoDatasBloqueadas();
}

function atualizarSelectsMesAnoBloqueio() {
    const selectMes = document.getElementById('cal-bloq-mes');
    const selectAno = document.getElementById('cal-bloq-ano');

    selectMes.innerHTML = mesesNomes.map((nome, idx) =>
        `<option value="${idx}" ${idx === calBloqMes ? 'selected' : ''}>${nome}</option>`
    ).join('');

    const anoAtual = new Date().getFullYear();
    const anosDatas = Object.keys(datasBloqueadasModal).map(d => parseInt(d.split('-')[0], 10)).filter(n => !isNaN(n));
    const anoMin = Math.min(anoAtual - 1, calBloqAno, ...(anosDatas.length ? anosDatas : [anoAtual]));
    const anoMax = Math.max(anoAtual + 5, calBloqAno, ...(anosDatas.length ? anosDatas : [anoAtual]));

    let anosHTML = "";
    for (let a = anoMin; a <= anoMax; a++) {
        anosHTML += `<option value="${a}" ${a === calBloqAno ? 'selected' : ''}>${a}</option>`;
    }
    selectAno.innerHTML = anosHTML;
}

function mudarMesCalendarioBloqueio(delta) {
    calBloqMes += delta;
    if (calBloqMes < 0) {
        calBloqMes = 11;
        calBloqAno--;
    } else if (calBloqMes > 11) {
        calBloqMes = 0;
        calBloqAno++;
    }
    atualizarSelectsMesAnoBloqueio();
    renderCalendarioBloqueio();
}

function selecionarMesAnoCalendarioBloqueio() {
    calBloqMes = parseInt(document.getElementById('cal-bloq-mes').value, 10);
    calBloqAno = parseInt(document.getElementById('cal-bloq-ano').value, 10);
    renderCalendarioBloqueio();
}

function renderCalendarioBloqueio() {
    const grid = document.getElementById('cal-bloq-grid');
    const primeiroDiaSemana = new Date(calBloqAno, calBloqMes, 1).getDay();
    const totalDiasMes = new Date(calBloqAno, calBloqMes + 1, 0).getDate();
    const hojeISO = obterDataHojeString();

    let html = "";
    for (let i = 0; i < primeiroDiaSemana; i++) {
        html += `<div class="cal-bloq-vazio"></div>`;
    }

    for (let dia = 1; dia <= totalDiasMes; dia++) {
        const mm = String(calBloqMes + 1).padStart(2, '0');
        const dd = String(dia).padStart(2, '0');
        const dataISO = `${calBloqAno}-${mm}-${dd}`;
        const bloqueado = !!datasBloqueadasModal[dataISO];
        const ehHoje = dataISO === hojeISO;

        html += `
            <button type="button"
                class="cal-bloq-dia${bloqueado ? ' bloqueado' : ''}${ehHoje ? ' hoje' : ''}"
                title="${dd}/${mm}/${calBloqAno} - ${bloqueado ? 'Bloqueado (clique para liberar)' : 'Disponível (clique para bloquear)'}"
                onclick="alternarDataBloqueada('${dataISO}')">
                ${dia}
            </button>
        `;
    }

    grid.innerHTML = html;
}

function alternarDataBloqueada(dataISO) {
    if (datasBloqueadasModal[dataISO]) {
        delete datasBloqueadasModal[dataISO];
    } else {
        datasBloqueadasModal[dataISO] = true;
    }
    renderCalendarioBloqueio();
    renderResumoDatasBloqueadas();
}

function bloquearPeriodoDatas() {
    const inicioStr = document.getElementById('bloq-periodo-inicio').value;
    const fimStr = document.getElementById('bloq-periodo-fim').value;

    if (!inicioStr || !fimStr) {
        return alert("Selecione a data inicial e a data final do período.");
    }
    if (inicioStr > fimStr) {
        return alert("A data inicial não pode ser maior que a data final.");
    }

    const [anoIni, mesIni, diaIni] = inicioStr.split('-').map(Number);
    const [anoFim, mesFim, diaFim] = fimStr.split('-').map(Number);
    const atual = new Date(anoIni, mesIni - 1, diaIni);
    const fim = new Date(anoFim, mesFim - 1, diaFim);

    const diffDias = Math.round((fim - atual) / 86400000);
    if (diffDias > 366) {
        return alert("Selecione um período de no máximo 1 ano por vez.");
    }

    while (atual <= fim) {
        const yyyy = atual.getFullYear();
        const mm = String(atual.getMonth() + 1).padStart(2, '0');
        const dd = String(atual.getDate()).padStart(2, '0');
        datasBloqueadasModal[`${yyyy}-${mm}-${dd}`] = true;
        atual.setDate(atual.getDate() + 1);
    }

    calBloqAno = anoIni;
    calBloqMes = mesIni - 1;
    atualizarSelectsMesAnoBloqueio();
    renderCalendarioBloqueio();
    renderResumoDatasBloqueadas();
}

function desbloquearPeriodoDatas() {
    const inicioStr = document.getElementById('bloq-periodo-inicio').value;
    const fimStr = document.getElementById('bloq-periodo-fim').value;

    if (!inicioStr || !fimStr) {
        return alert("Selecione a data inicial e a data final do período.");
    }
    if (inicioStr > fimStr) {
        return alert("A data inicial não pode ser maior que a data final.");
    }

    const [anoIni, mesIni, diaIni] = inicioStr.split('-').map(Number);
    const [anoFim, mesFim, diaFim] = fimStr.split('-').map(Number);
    const atual = new Date(anoIni, mesIni - 1, diaIni);
    const fim = new Date(anoFim, mesFim - 1, diaFim);

    const diffDias = Math.round((fim - atual) / 86400000);
    if (diffDias > 366) {
        return alert("Selecione um período de no máximo 1 ano por vez.");
    }

    while (atual <= fim) {
        const yyyy = atual.getFullYear();
        const mm = String(atual.getMonth() + 1).padStart(2, '0');
        const dd = String(atual.getDate()).padStart(2, '0');
        delete datasBloqueadasModal[`${yyyy}-${mm}-${dd}`];
        atual.setDate(atual.getDate() + 1);
    }

    calBloqAno = anoIni;
    calBloqMes = mesIni - 1;
    atualizarSelectsMesAnoBloqueio();
    renderCalendarioBloqueio();
    renderResumoDatasBloqueadas();
}

function removerDataBloqueada(dataISO) {
    delete datasBloqueadasModal[dataISO];
    renderCalendarioBloqueio();
    renderResumoDatasBloqueadas();
}

function irParaDataBloqueada(dataISO) {
    const [ano, mes] = dataISO.split('-').map(Number);
    calBloqAno = ano;
    calBloqMes = mes - 1;
    atualizarSelectsMesAnoBloqueio();
    renderCalendarioBloqueio();
}

function limparDatasBloqueadas() {
    if (Object.keys(datasBloqueadasModal).length === 0) return;
    if (confirm("Deseja remover todas as datas bloqueadas deste serviço?")) {
        datasBloqueadasModal = {};
        renderCalendarioBloqueio();
        renderResumoDatasBloqueadas();
    }
}

function renderResumoDatasBloqueadas() {
    const datasOrdenadas = Object.keys(datasBloqueadasModal).filter(d => datasBloqueadasModal[d]).sort();
    const contador = document.getElementById('bloq-contador');
    const lista = document.getElementById('bloq-lista-tags');

    contador.innerText = `${datasOrdenadas.length} data(s) bloqueada(s)`;

    if (datasOrdenadas.length === 0) {
        lista.innerHTML = `<span style="font-size:12px; color:#718096;">Nenhuma data bloqueada. Clique nos dias do calendário ou use o período acima.</span>`;
        return;
    }

    lista.innerHTML = datasOrdenadas.map(dataISO => {
        const dataPtBr = dataISO.split('-').reverse().join('/');
        return `
            <span class="bloq-tag">
                <span class="bloq-tag-data" title="Ir para o mês no calendário" onclick="irParaDataBloqueada('${dataISO}')">${dataPtBr}</span>
                <button type="button" class="bloq-tag-remove" title="Remover bloqueio" onclick="removerDataBloqueada('${dataISO}')">&times;</button>
            </span>
        `;
    }).join('');
}

async function salvarConfigServico() {
    const id = document.getElementById('modal-servico-id').value;
    const config = { dias: {}, horarios: {}, datasBloqueadas: {} };

    document.querySelectorAll('.chk-dia').forEach(chk => { config.dias[chk.value] = chk.checked; });
    document.querySelectorAll('.chk-hora').forEach(chk => { config.horarios[chk.value] = chk.checked; });

    Object.keys(datasBloqueadasModal).forEach(dataISO => {
        if (datasBloqueadasModal[dataISO]) {
            config.datasBloqueadas[dataISO] = true;
        }
    });

    await dbAgenda.ref(`servicos/${id}/config`).set(config);
    alert("Configurações salvas!");
    fecharModal('modal-editar-servico');
}