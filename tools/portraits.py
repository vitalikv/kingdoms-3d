"""Render the five in-game portraits from the equipped Wardrobe models."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wardrobe import portraits, root, scene, starters

filenames = {
    "Boris": "Woodcutter",
    "Daria": "Farmer",
    "Prokhor": "Miner",
    "Yaroslav": "Archer",
    "Ratmir": "Swordsman",
}
scene.cycles.samples = 32
portraits(starters(), root / "src" / "assets" / "portraits", filenames, 192)
