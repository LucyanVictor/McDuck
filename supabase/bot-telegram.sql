-- =====================================================================
-- McDuck — tabela de apoio do bot do Telegram
-- Guarda perguntas em aberto (ex.: "qual Nubank?") e o último lançamento
-- para o botão Desfazer. Só a função do servidor acessa (sem acesso pelo site).
-- COMO USAR: Supabase > SQL Editor > New query > cole tudo > Run
-- =====================================================================
create table if not exists public.bot_pendente (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  chat_id   text not null,
  tipo      text not null,              -- 'pergunta' ou 'feito'
  dados     jsonb not null default '{}',
  criado_em timestamptz not null default now()
);
alter table public.bot_pendente enable row level security;   -- sem políticas: o site não lê nem grava
create index if not exists bot_pendente_user_idx on public.bot_pendente (user_id, tipo, id desc);

-- limpeza: apaga registros com mais de 30 dias sempre que o bot grava algo
create or replace function public.bot_pendente_limpa() returns trigger language plpgsql as $$
begin
  delete from public.bot_pendente where criado_em < now() - interval '30 days';
  return new;
end $$;
drop trigger if exists bot_pendente_limpa on public.bot_pendente;
create trigger bot_pendente_limpa after insert on public.bot_pendente for each statement execute function public.bot_pendente_limpa();

select 'Tabela do bot criada' as resultado;
