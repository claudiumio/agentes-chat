# Every sheet of the app on the one tray: the ones a link opens, a request read, refused and approved, a file shared, and
# the choices a field asks. In both looks, the moves filmed once.
C2 = "00000000-0000-4000-8000-0000000000c2"
ADA = "00000000-0000-4000-8000-0000000000a1"
MAC = "00000000-0000-4000-8000-000000000951"

ROUTES = [
    ("aprovar", "team-pt", "/approval/ap-merge"), ("novo", "team-pt", "/new"),
    ("nova-conversa", "team-pt", "/new-chat"), ("novo-canal", "work-pt", "/new-channel"),
    ("sugestao", "help-pt", "/feedback"), ("workspaces", "work-pt", "/workspaces-sheet"),
    ("mais-workspace", "work-pt", "/me/add-workspace"), ("avisos", "work-pt", "/push-ask"),
    ("compartilhar", "work-pt", "/share-to"), ("wiki-nova", "work-pt", "/wiki-new"),
    ("consulta", "work-pt", f"/consultation/consult-deploy?channel={C2}"),
    ("trocar-computador", "outage-pt", f"/switch-computer/{MAC}"), ("computador-novo", "preparing-pt", "/computer-setup"),
    ("primeiros-passos", "work-pt", "/arrival-tour"), ("boas-vindas", "work-pt", "/arrival-photo"),
    ("onde", "signed-out-pt", "/where"),
]


def routes(look):
    def walk(p):
        for name, world, path in ROUTES:
            p.open(world, path, look, wait=1.6)
            p.shot(f"tray-{name}-{look}")
    walk.__name__ = f"routes_{look}"
    return walk


def step(p, name, label, how="in", wait=1.2, **more):
    if not p.press(label, how=how, wait=wait, **more):
        p.tree(f"{name}-sem")
        return False
    p.shot(name)
    return True


def request(p):
    for look in ("light", "dark"):
        base = f"tray-pedido-{look}"
        p.open("work-pt", "/approval/ap-email", look, wait=1.6)
        p.shot(base)
        step(p, f"{base}-inteiro", "Ver o e-mail inteiro")
        step(p, f"{base}-detalhes", "Ver detalhes")
        p.press("Voltar", how="is", wait=1.0)
        step(p, f"{base}-recusar", "Recusar", how="is", wait=1.8)
        p.ask("type", text="Espere a nova tabela")
        time.sleep(0.6)
        p.shot(f"{base}-motivo")
        step(p, f"{base}-fechado", "Fechar", how="is", wait=1.4)
        p.open("work-pt", "/approval/ap-email", look, wait=1.6)
        step(p, f"{base}-mais", "Mais opções", how="is", wait=1.4)
    p.open("work-pt", "/approval/ap-email", "light", wait=1.6)
    p.tree("tray-pedido")


def request_film(p):
    """The same tray from page to page, then approved: the button says so and the tray goes."""
    p.open("review-home", "/approval/ap-g1", "light", wait=1.6)
    p.record("tray-pedido-filme")
    time.sleep(1.0)
    p.press("Ver detalhes", wait=1.4)
    p.press("Voltar", how="is", wait=1.4)
    p.press("Recusar", how="is", wait=1.8)
    p.press("Voltar", how="is", wait=1.6)
    at = p.find("Segure para aprovar", how="in")
    if at:
        p.hold(at[0] + at[2] / 2, at[1] + at[3] / 2, 1.2, wait=2.6)
    p.cut()
    p.shot("tray-pedido-aprovado")


def share(p):
    for look in ("light", "dark"):
        base = f"tray-arquivo-{look}"
        p.open("work-pt", "/file-share?id=file-first", look, wait=1.8)
        p.shot(base)
        step(p, f"{base}-publico", "Link público", wait=1.8)
        if step(p, f"{base}-quem", "Quem vê", wait=1.4):
            step(p, f"{base}-nivel", "Todos", wait=1.4)
    p.open("work-pt", "/file-share?id=file-first", "light", wait=1.8)
    p.tree("tray-arquivo")


def pressed(p, name, look, world, path, *labels, wait=1.6, how="start"):
    """Opens a screen, presses what is named one after the other, and shoots what came."""
    p.open(world, path, look, wait=1.4)
    for label in labels:
        if isinstance(label, tuple):
            p.tap(*label, wait=wait)
        elif not p.press(label, how=how, wait=wait):
            p.shot(f"escolha-{name}-{look}-sem")
            p.tree(f"escolha-{name}-{look}-sem")
            return False
    p.shot(f"escolha-{name}-{look}")
    return True


def choices(p):
    for look in ("light", "dark"):
        pressed(p, "tarefa-prioridade", look, "work-pt", "/issues/128", "Prioridade", how="in")
        pressed(p, "tarefa-prazo", look, "work-pt", "/issues/128", "Prazo", how="in")
        pressed(p, "tarefa-responsavel", look, "work-pt", "/issues/128", "Responsável", how="in")
        pressed(p, "evento-repete", look, "work-pt", "/calendar/new", "Repete")
        pressed(p, "evento-lembrete", look, "work-pt", "/calendar/new", "Lembrete")
        pressed(p, "tema", look, "team-pt", "/me/appearance", "Tema", how="in")
        pressed(p, "sons", look, "team-pt", "/me/appearance", "Estilo", how="in")
        p.open("team-pt", f"/agent/{ADA}", look, wait=1.6)
        p.tap(366, 84, wait=1.6)
        p.shot(f"escolha-agente-mais-{look}")
        p.open("team-pt", "/drive", look, wait=1.6)
        p.hold(100, 470, 0.9, wait=1.8)
        p.shot(f"escolha-arquivo-{look}")
        pressed(p, "drive-mais", look, "team-pt", "/drive", (374, 776))


def apps(p):
    """What a connection's own sheets show: a mailbox, Maestri, an account of an AI, a plugin's install."""
    for look in ("light", "dark"):
        for name, path in (("conectores", "/connectors"), ("contas", "/ai-accounts"), ("cofre", "/settings/vault")):
            p.open("work-pt", path, look, wait=1.6)
            p.shot(f"app-{name}-{look}")
    p.open("work-pt", "/connectors", "light", wait=1.6)
    p.tree("app-conectores")


WALKS = [("iPhone 17", [routes("light"), request, request_film, share, choices, apps, routes("dark")])]
