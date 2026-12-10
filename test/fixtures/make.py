# Generuje przykładowe katalogi Excela do testów: python3 test/fixtures/make.py
from pathlib import Path
from openpyxl import Workbook
here = Path(__file__).parent

# 1) tabela z nagłówkiem
wb = Workbook(); ws = wb.active; ws.title = "Cennik"
ws.append(["Katalog hurtowni - MAGAZYN NR. 2"])
ws.append([])
ws.append(["Marka", "Nazwa", "Pojemność", "Stężenie", "Płeć", "Tester", "Sospiro", "Dopłata", "Dostępność"])
rows = [
    ("Christian Dior", "Sauvage", 100, "EDP", "Męskie", "", "", "", "tak"),
    ("Christian Dior", "Sauvage", 100, "EDP", "Męskie", "tak", "", "", "tak"),
    ("Tom Ford", "Lost Cherry", 50, "", "Unisex", "", "", 25, "tak"),
    ("Chanel", "Coco Mademoiselle", 100, "EDP", "Damskie", "", "x", "", "tak"),
    ("Lancome", "La Vie Est Belle", 75, "", "Damskie", "", "", "", "brak"),
]
for i in range(12):
    rows.append(("Zara", f"Test Zapach {i+1}", 90, "EDT", "Damskie" if i % 2 else "Męskie", "", "", "", "tak"))
for r in rows: ws.append(list(r))
ws.append(["", "", "", "", "", "", "", "", ""])
ws.append(["TESTERY DAMSKIE"])
ws.append(["Gucci", "Bloom", 100, "EDP", "", "", "", "", "tak"])
wb.save(here / "katalog-tabela.xlsx")

# 2) lista jak na Telegramie (jedna kolumna, nagłówki sekcji), druga zakładka = testery
wb = Workbook(); ws = wb.active; ws.title = "Perfumy"
lines = ["MAGAZYN NR. 3", "DAMSKIE",
         "CHANEL CHANCE EAU TENDRE 100ML EDT PREMIUM", "LANCOME IDOLE 75ML EDP +20 ZŁ",
         "MĘSKIE", "CHRISTIAN DIOR SAUVAGE 100ML EDP PREMIUM", "OBECNIE BRAK:", "PACO RABANNE 1 MILLION 100ML EDT"]
lines += [f"ARMANI CODE NR {i} 75ML EDT" for i in range(10)]
lines += ["SOSPIRO W CENIE PROMOCYJNEJ", "CHANEL CHANCE EAU TENDRE 100ML EDT PREMIUM"]
for l in lines: ws.append([l])
ws2 = wb.create_sheet("Testery męskie")
for l in ["BLEU DE CHANEL 100ML EDP", "HUGO BOSS BOTTLED 100ML EDT"]: ws2.append([l])
wb.save(here / "katalog-lista.xlsx")
