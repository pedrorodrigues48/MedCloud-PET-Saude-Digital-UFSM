# Segurança

O MedCloud guarda dados de saúde. Se você achou uma falha de segurança, obrigado por avisar.

## Como avisar

**Não abra uma issue pública.** Use o aviso privado do GitHub:

1. Abra a aba [Security](https://github.com/pedrorodrigues48/medcloud-pet-saude-digital-ufsm/security) do repositório.
2. Clique em **Report a vulnerability**.
3. Conte o que encontrou e, se puder, como reproduzir.

Só a equipe do projeto vê o aviso. A gente responde assim que possível e combina com você quando a correção
pode ser divulgada.

## O que conta

- Acesso a exames ou laudos de outra pessoa.
- Envio de exames sem login do laboratório.
- Chave secreta, senha ou dado de paciente exposto no código ou no histórico.

A chave publicável do Supabase (`sb_publishable_...`) aparece no portal de propósito e não é segredo.

## Versão com suporte

Só a versão mais recente do portal e do app (a última [Release](https://github.com/pedrorodrigues48/medcloud-pet-saude-digital-ufsm/releases/latest)) recebe correções.
