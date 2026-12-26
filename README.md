# CineState

Site responsivo de diário e comunidade de cinema, com interface em azul-marinho e amarelo. Foi preparado para celular e computador e pode ser instalado como atalho/PWA no celular.

## O que já está implementado

- Login e cadastro por Google usando Supabase Auth.
- Primeiro acesso com criação de username exclusivo, nome de exibição e bio.
- Perfil editável, foto por upload, histórico, média pessoal, favoritos e críticas.
- Catálogo real do TMDB: tendências, populares, mais bem avaliados, pesquisa, filtros de gênero/ano/ordenação e página de detalhes com sinopse, duração, gêneros, direção e elenco.
- Lista pessoal de filmes para assistir e diário de filmes assistidos com data, avaliação de 0 a 5 em passos de meia estrela, crítica e favorito.
- Grupos independentes com criador, membros, descrição, convite por código/link, estante compartilhada, sugestões e estado assistido/quero assistir.
- Nota individual por integrante em cada filme de cada grupo, com crítica, edição da própria nota, média coletiva (convertida para escala de 0–10), contagem de avaliações e pendências.
- Estatísticas do grupo: melhor e menor avaliação, integrante mais ativo, filme mais divisivo e gênero mais presente.
- Banco com Row Level Security (RLS) para separar dados pessoais e limitar dados de grupos aos integrantes.

O projeto não contém filmes fictícios permanentes. O catálogo depende da API TMDB configurada pelo proprietário do site.

## Requisitos

- Node.js 22.12 ou superior (ou 20.19 ou superior).
- Uma conta/projeto Supabase.
- Uma chave de API v3 do TMDB.
- GitHub e Cloudflare para publicação (ambos têm opções gratuitas; cada serviço mantém seus próprios limites e termos).

## 1. Criar o projeto Supabase

1. Acesse <https://supabase.com/dashboard> e crie um projeto.
2. Escolha uma senha forte para o banco e guarde-a fora do repositório.
3. Abra **SQL Editor** no painel do projeto.
4. Abra o arquivo `supabase/schema.sql` deste projeto, copie todo o conteúdo e execute no SQL Editor.
5. Em **Project Settings → API**, copie a Project URL e a chave pública `anon` ou `publishable`.

O SQL cria tabelas, índices, gatilho de perfil, RPCs para criação/entrada em grupos, políticas RLS e o bucket público de avatares. Não coloque a `service_role` key no navegador ou no arquivo `.env.local`.

## 2. Ativar login com Google

1. No Supabase, abra **Authentication → Providers → Google** e habilite o provedor.
2. Siga o assistente do Supabase para criar um OAuth Client ID e Client Secret no Google Cloud Console: <https://console.cloud.google.com/apis/credentials>.
3. No cliente OAuth do Google, configure como URI de redirecionamento autorizado o callback mostrado pelo Supabase. Normalmente tem o formato `https://SEU-PROJETO.supabase.co/auth/v1/callback`.
4. Copie o Client ID e Client Secret do Google para os campos do provedor Google no Supabase e salve.
5. No Supabase, em **Authentication → URL Configuration**, configure a Site URL e as Redirect URLs. Durante o desenvolvimento, adicione `http://localhost:5173/**`. Depois de publicar, adicione também o domínio do CineState com `/**` (por exemplo, `https://cinestate.pages.dev/**`) para preservar links de convite no retorno do login.

A autenticação Google só funciona depois dessas configurações externas. O botão do site já usa o fluxo OAuth do Supabase.

## 3. Obter a chave TMDB

1. Crie/acesse uma conta em <https://www.themoviedb.org/>.
2. Abra **Account Settings → API** e solicite uma API Key v3 (a chave de aplicação).
3. Leia e aceite os termos do TMDB. A aprovação/uso da API é sujeito às regras atuais do TMDB.

O CineState usa a API v3 a partir do navegador, então `VITE_TMDB_API_KEY` fica embutida no JavaScript publicado e é visível para quem inspecionar o site. Use apenas a chave pública de aplicação do TMDB; nunca coloque tokens secretos, credenciais do Supabase ou service-role keys no frontend. A documentação do TMDB observa que o registro da API não é otimizado para celular; fazer essa etapa em um computador pode ser mais fácil.

## 4. Configurar o projeto

1. Duplique o arquivo `.env.example` e renomeie a cópia para `.env.local`.
2. Preencha:

```env
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=SUA_CHAVE_PUBLICA_ANON_OU_PUBLISHABLE
VITE_TMDB_API_KEY=SUA_CHAVE_API_TMDB
```

3. No terminal, dentro da pasta `cinestate`, execute:

```bash
npm install
npm run dev
```

4. Abra `http://localhost:5173`.

Para criar a versão publicada:

```bash
npm run build
```

Os arquivos prontos para hospedagem ficarão na pasta `dist`.

## 5. Publicar com GitHub + Cloudflare Pages

1. Crie um repositório no <https://github.com/> e envie os arquivos do projeto. **Não envie `.env.local`**.
2. No painel Cloudflare, abra **Workers & Pages → Create → Pages → Connect to Git** e conecte o repositório.
3. Configure o comando de build como `npm run build` e o diretório de saída como `dist`.
4. Nas variáveis de ambiente do projeto no Cloudflare, adicione `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_TMDB_API_KEY` para o ambiente de produção.
5. Faça o deploy.
6. Copie o domínio final do Cloudflare e adicione-o às Redirect URLs no Supabase como `https://SEU-SITE.pages.dev/**`. Atualize também a Site URL para o domínio publicado.
7. No Google Cloud Console, se o assistente exigir origens JavaScript autorizadas, adicione o domínio publicado. O callback OAuth autorizado continua sendo o callback do Supabase.

## Segurança e observações

- O frontend só usa a chave pública do Supabase. A proteção real dos dados é feita pelas regras RLS incluídas no SQL.
- Dados pessoais (assistidos, notas, críticas e lista de desejos) são acessíveis somente pelo próprio usuário autenticado.
- Dados de grupo são acessíveis apenas aos integrantes; cada integrante pode inserir/editar/excluir sua própria avaliação.
- O código de convite é um segredo de entrada do grupo: compartilhe apenas com quem deseja convidar.
- A média de um filme no grupo usa somente as notas enviadas; integrantes sem nota não são contabilizados como nota zero. A escala coletiva exibida é `média de estrelas × 2`.
- O código inclui planos/serviços com faixas gratuitas, mas não promete disponibilidade ilimitada ou gratuidade permanente. Supabase, Cloudflare e TMDB podem alterar cotas, exigências ou termos.
- O TMDB exige atribuição. O CineState exibe a frase de atribuição no rodapé do app; verifique também as regras de marca e uso comercial vigentes. A documentação atual do Cloudflare direciona novos projetos React + Vite ao fluxo Workers; Pages continua documentado para projetos Pages existentes. O guia Pages usado acima é a opção de publicação estática simples caso continue disponível para sua conta: <https://developers.cloudflare.com/pages/framework-guides/deploy-a-react-site/>. Guia atual React + Vite Workers: <https://developers.cloudflare.com/workers/framework-guides/web-apps/react/>.

## Estrutura

```text
cinestate/
├── public/                 # ícone e manifesto PWA
├── src/
│   ├── lib/                 # clientes Supabase e TMDB
│   ├── App.tsx              # telas e fluxos do app
│   ├── main.tsx             # entrada React
│   ├── styles.css           # identidade visual responsiva
│   └── types.ts             # tipos compartilhados
├── supabase/schema.sql      # banco, RPCs e políticas RLS
├── .env.example             # modelo de variáveis
└── package.json
```

## Próximas melhorias possíveis

- Moderação e remoção de integrantes por administradores do grupo.
- Notificações de novas sugestões e avaliações.
- Exportação de histórico e críticas.
- Página pública opcional do perfil, com controles de privacidade.
- Paginação e cache do catálogo para reduzir chamadas à API.
