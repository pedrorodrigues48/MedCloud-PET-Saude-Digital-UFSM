/**
 * Aviso de privacidade (LGPD). O mesmo texto está em portal-laboratorio/privacidade.html;
 * tests/app/privacidade.test.mjs confere que os dois têm as mesmas seções e a mesma versão.
 * Rascunho para revisão da orientação e da assessoria jurídica da UFSM antes de publicar.
 */

export const VERSAO_PRIVACIDADE = '08/12/2026';

/** Contato do projeto e encarregado de dados (a definir pela equipe antes de publicar). */
export const CONTATO_PRIVACIDADE = '[e-mail de contato do projeto, a definir]';
export const ENCARREGADO_PRIVACIDADE = '[nome do encarregado de dados, a definir]';

export type SecaoPrivacidade = { titulo: string; paragrafos: string[] };

export const SECOES_PRIVACIDADE: SecaoPrivacidade[] = [
  {
    titulo: 'Quem cuida dos seus dados',
    paragrafos: [
      'O MedCloud é um projeto do PET-Saúde Digital da Universidade Federal de Santa Maria (UFSM). O projeto é o controlador dos dados tratados pelo app, pelo portal do laboratório e pela página do médico.',
      `Encarregado de dados: ${ENCARREGADO_PRIVACIDADE}. Contato para qualquer pedido sobre seus dados: ${CONTATO_PRIVACIDADE}.`,
      'O laboratório que fez o seu exame é responsável pelos dados do próprio atendimento. O médico que vê os exames que você mostra responde pelo sigilo deles, como em qualquer consulta.',
    ],
  },
  {
    titulo: 'Para que usamos',
    paragrafos: [
      'Só para levar o resultado do seu exame do laboratório até o seu celular e, quando você quiser, mostrá-lo a um médico. Não vendemos, não usamos para propaganda e não fazemos perfil seu.',
      'São dados de saúde (dados sensíveis). A base legal é o seu consentimento específico (LGPD, art. 11, I), que você dá ao criar a conta, marcando que leu este aviso. O app guarda a data e a versão do aviso que você aceitou.',
      'Se não quiser consentir, não crie a conta: o laboratório continua entregando o seu laudo pelos meios dele. Você pode retirar o consentimento quando quiser, apagando a conta.',
    ],
  },
  {
    titulo: 'Quais dados',
    paragrafos: [
      'Da sua conta: e-mail, senha (o Supabase guarda só um resumo irreversível dela) e o código do paciente ligado à conta.',
      'Dos exames: tipo, data, valores lidos do laudo e o PDF do laudo. O laboratório envia o PDF sem o nome original do arquivo.',
      'Registros de segurança: quando um laudo foi aberto, quando um compartilhamento com o médico foi criado, aberto ou encerrado, e um resumo irreversível do endereço de internet de quem errou o código.',
    ],
  },
  {
    titulo: 'Onde ficam',
    paragrafos: [
      'No seu celular: a lista de exames e os PDFs. É aqui que eles ficam de verdade.',
      'No seu Google Drive, se você fizer backup: numa pasta escondida que só este app vê, na sua própria conta Google.',
      'No servidor (Supabase, com o banco nos Estados Unidos, e Vercel, também nos Estados Unidos): a conta e os exames que ainda esperam o app baixar. Enquanto esperam, eles ficam guardados com acesso restrito, mas sem cifra de ponta a ponta: a equipe técnica do projeto e esses provedores conseguem acessá-los.',
      'Como os servidores ficam fora do Brasil, há transferência internacional de dados, feita com o seu consentimento específico (LGPD, art. 33, VIII).',
      'Ao mostrar ao médico, o app cifra os exames escolhidos no celular. O servidor guarda só o arquivo cifrado e não consegue abri-lo: a chave está no código que você mostra.',
    ],
  },
  {
    titulo: 'Por quanto tempo',
    paragrafos: [
      'Exame enviado pelo laboratório para uma conta: até o app baixá-lo, quando o servidor apaga a cópia dele; se ninguém baixar, é apagado em 30 dias. Quem ainda usa a versão antiga do app, sem conta: o exame fica no servidor até essa versão ser desligada.',
      'Compartilhamento com o médico: só enquanto o médico pode ver, no máximo 30 minutos. Quando o tempo acaba ou você encerra, o arquivo cifrado é apagado (se o celular estiver sem internet nessa hora, na limpeza seguinte, em até um dia).',
      'Registros de abertura de laudo e de compartilhamento: 180 dias. Resumo do endereço de internet de quem errou o código: 1 dia.',
      'Conta: até você apagá-la. O que está no celular e no seu Drive fica com você, até você apagar.',
    ],
  },
  {
    titulo: 'O que o médico vê',
    paragrafos: [
      'Só os exames que você escolheu, por no máximo 30 minutos, na página do médico, sem login. A página não salva nada no navegador e limpa a tela quando o tempo acaba.',
      'Nenhum sistema impede alguém de tirar foto da tela ou de guardar um PDF aberto. Mostre só o que quiser mostrar, e só a quem confia.',
    ],
  },
  {
    titulo: 'Seus direitos',
    paragrafos: [
      'Pela Lei Geral de Proteção de Dados (Lei 13.709/2018, art. 18), você pode: saber se tratamos seus dados e ter acesso a eles; corrigi-los; pedir que sejam apagados; levá-los para outro serviço; saber com quem são compartilhados; saber o que acontece se não consentir; e retirar o consentimento.',
      'No app, em "Conta e backup", "Apagar minha conta" apaga do servidor seus exames, compartilhamentos, registros e o seu login (os arquivos saem em até um dia). Fica só um resumo irreversível do seu código, para que ninguém volte a usá-lo. O que está no celular e no seu Drive você apaga por lá. Registros técnicos dos provedores seguem os prazos deles.',
      'Para os outros pedidos, escreva para o contato acima. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).',
    ],
  },
  {
    titulo: 'Quem mais participa',
    paragrafos: [
      'Supabase (banco, login e envio dos e-mails da conta), Vercel (site e API) e Google (backup no Drive, só se você usar) prestam serviço ao projeto e seguem as regras de privacidade deles.',
    ],
  },
];
