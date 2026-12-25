# The Drive on the places' mould: the last files as their own pages, the words over the list and its menu, folders, the
# list and the cards, a file, a picture and a folder opened, what a hold offers. Then what no device had seen of Agentes
# yet: its filters with people in them, the choice of several, a row held, a department's menu and fold.
import time

DRIVE = "/drive"
TEAM = "/agents"


def middle(at):
    return at[0] + at[2] / 2, at[1] + at[3] / 2


def back(p):
    """From the glass's left edge, as a thumb goes back."""
    p.drag(2, 460, 370, 460, speed=1300, wait=1.6)


def row_of(p, name, index=0):
    return p.find(f"{name},", how="start", index=index, wait=2)


def pick(p, *words):
    """The round button's menu, then a word of it."""
    if not p.press("Exibição", how="is", wait=1.4):
        return False
    for w in words:
        if not p.press(w, how="is", wait=1.6):
            return False
    return True


def day(look):
    def walk(p):
        base = f"drive-{look}"
        p.open("review-drive", DRIVE, look, wait=3.0)
        p.shot(base)
        p.tree(base)
        for i in range(1, 7):
            p.drag(340, 230, 80, 230, speed=1100, wait=0.9)
            if i in (2, 4, 6):
                p.shot(f"{base}-faixa-{i}")
        p.drag(200, 700, 200, 380, speed=900, wait=1.2)
        p.shot(f"{base}-lista")
        p.drag(200, 700, 200, 180, speed=1500, wait=1.6)
        p.shot(f"{base}-lista-2")
        p.open("review-drive", DRIVE, look, wait=2.4)
        for name in ("Textos", "Imagens"):
            if p.press(name, how="is", wait=1.8):
                p.shot(f"{base}-{name.lower()}")
        p.press("Tudo", how="is", wait=1.6)
        if p.press("Exibição", how="is", wait=1.6):
            p.shot(f"{base}-menu")
            if p.press("Quadros", how="is", wait=1.8):
                p.shot(f"{base}-quadros")
        p.press("Tudo", how="is", wait=1.6)
        if pick(p, "Grade"):
            p.shot(f"{base}-grade")
            p.drag(200, 700, 200, 260, speed=1100, wait=1.6)
            p.shot(f"{base}-grade-2")
            p.drag(200, 260, 200, 760, speed=1500, wait=1.6)
            pick(p, "Lista")
        if pick(p, "Tipo"):
            p.drag(200, 700, 200, 420, speed=900, wait=1.4)
            p.shot(f"{base}-tipo")
            p.drag(200, 300, 200, 780, speed=1500, wait=1.6)
            pick(p, "Mais recentes")
        p.open("review-drive", "/folder/d-campanhas", look, wait=2.6)
        p.shot(f"{base}-pasta")
        p.open("review-drive", "/folder/d-financeiro", look, wait=2.2)
        p.shot(f"{base}-pasta-vazia")
        p.open("review-drive-empty", DRIVE, look, wait=2.4)
        p.shot(f"{base}-vazio")
    walk.__name__ = f"day_{look}"
    return walk


def doors(p):
    """A card, a row, a picture and a folder, each into what it opens and back; a row and a card held; the +."""
    p.open("review-drive", DRIVE, "light", wait=2.6)
    p.record("drive-portas")
    time.sleep(0.6)
    p.tap(130, 200, wait=2.4)
    p.shot("drive-cartao")
    back(p)
    p.drag(200, 640, 200, 470, speed=700, wait=1.2)
    at = row_of(p, "Vendas de outubro", 1)
    if at:
        p.tap(*middle(at), wait=2.4)
        p.shot("drive-linha")
        back(p)
    at = row_of(p, "vitrine-de-natal.png", 1)
    if at:
        p.hold(*middle(at), wait=1.6)
        p.shot("drive-segurar")
        p.tap(200, 84, wait=1.4)
        p.tap(*middle(at), wait=2.4)
        p.shot("drive-foto")
        p.press("Fechar", how="is", wait=1.6)
    p.cut()
    p.open("review-drive", DRIVE, "light", wait=2.4)
    p.record("drive-pasta-abre")
    time.sleep(0.5)
    if p.press("Campanhas", how="is", wait=2.0):
        p.shot("drive-pasta-aberta")
        if p.press("Natal", how="is", wait=2.0):
            p.shot("drive-pasta-dentro")
            back(p)
        back(p)
    p.hold(130, 200, wait=1.6)
    p.shot("drive-segurar-cartao")
    p.tap(200, 700, wait=1.4)
    p.cut()
    if p.press("Criar um arquivo", how="is", wait=1.6):
        p.shot("drive-criar")
        p.tap(200, 700, wait=1.2)
    p.tree("drive-portas-fim")


def moves(p):
    """The words pressed one after the other, the list turned into cards and back, a pull, and the page read down."""
    p.open("review-drive", DRIVE, "light", wait=2.6)
    p.record("drive-filme")
    time.sleep(0.8)
    for name in ("Textos", "Planilhas", "Imagens", "Tudo"):
        p.press(name, how="is", wait=1.3)
    pick(p, "Grade")
    pick(p, "Lista")
    p.drag(200, 420, 200, 760, speed=700, after=0.5, wait=2.8)
    p.drag(200, 700, 200, 240, speed=1400, wait=1.4)
    p.drag(200, 700, 200, 240, speed=1400, wait=1.4)
    p.drag(200, 240, 200, 800, speed=1800, wait=1.0)
    p.drag(200, 240, 200, 800, speed=1800, wait=1.6)
    p.cut()


def team(look):
    def walk(p):
        """Agentes' filters with people in them, and the choice of several."""
        base = f"agentes-{look}"
        p.open("review-agents", TEAM, look, wait=2.4)
        if p.press("Trabalhando,", how="start", wait=1.8):
            p.shot(f"{base}-trabalhando")
        if p.press("Livres", how="is", wait=1.8):
            p.shot(f"{base}-livres")
        p.press("Todos", how="is", wait=1.6)
        if p.press("Ver os agentes", how="is", wait=1.4) and p.press("Selecionar", how="start", wait=1.6):
            p.shot(f"{base}-escolher")
            p.drag(200, 700, 200, 430, speed=800, wait=1.4)
            for name in ("Cora", "Lia", "Mel"):
                at = row_of(p, name)
                if at and 200 < at[1] < 740:
                    p.tap(*middle(at), wait=0.8)
            p.shot(f"{base}-escolher-2")
            if p.press("Mudar", how="is", wait=1.6):
                p.shot(f"{base}-escolher-mudar")
                if p.press("Mudar setor", how="start", wait=2.0):
                    p.shot(f"{base}-escolher-setor")
                    p.press("Fechar", how="is", wait=1.4)
            p.press("Cancelar", how="is", wait=1.6)
            p.shot(f"{base}-escolher-fim")
    walk.__name__ = f"team_{look}"
    return walk


def held(p):
    """A row of Agentes held, a department's menu and fold, and a conversation held in Conversas."""
    p.open("review-agents", TEAM, "light", wait=2.4)
    at = row_of(p, "Tito", 1) or row_of(p, "Tito")
    if at:
        p.hold(220, at[1] + at[3] / 2, wait=1.8)
        p.shot("agentes-segurar")
        p.tap(200, 84, wait=1.4)
    p.drag(200, 700, 200, 330, speed=900, wait=1.6)
    p.record("agentes-setor")
    time.sleep(0.4)
    for name in ("Opções de Marketing", "Opções de Atendimento"):
        if p.press(name, how="is", wait=1.6):
            p.shot("agentes-setor-menu")
            p.tap(200, 84, wait=1.4)
            break
    for name in ("Marketing", "Atendimento"):
        if p.press(name, how="is", wait=1.6):
            p.shot("agentes-setor-fechado")
            p.press(name, how="is", wait=1.4)
            break
    p.cut()
    p.open("review-agents-live", TEAM, "light", wait=1.2)
    p.record("agentes-ao-vivo")
    time.sleep(14)
    p.drag(340, 230, 120, 230, speed=1100, wait=4)
    p.shot("agentes-ao-vivo-1")
    for _ in range(3):
        p.drag(340, 230, 120, 230, speed=1300, wait=0.7)
    time.sleep(3)
    p.shot("agentes-ao-vivo-2")
    for _ in range(4):
        p.drag(120, 230, 340, 230, speed=1300, wait=0.6)
    p.cut()
    p.open("review-home", "/", "light", wait=2.4)
    for name in ("Mel,", "Otto,"):
        at = p.find(name, how="start", index=0, wait=2)
        if at and at[1] < 740:
            p.hold(220, at[1] + at[3] / 2, wait=2.0)
            p.shot("conversas-segurar")
            p.tap(200, 60, wait=1.4)
            break


WALKS = [("iPhone 17", [day("light"), doors, moves, team("light"), held, day("dark"), team("dark")])]
