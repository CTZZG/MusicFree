"""Read public Launcher nodes and check pixels from the same device screenshot."""
import re
import subprocess
import sys
from pathlib import Path
from xml.etree import ElementTree as ET


def bounds(xml, launcher, name, expected):
    tree = ET.parse(xml)
    for node in tree.iter("node"):
        attrs = node.attrib
        if attrs.get("package") not in (launcher, "fun.upup.musicfree"):
            continue
        rid = attrs.get("resource-id", "")
        if name == "confirm":
            if attrs.get("package") != launcher or not (
                re.fullmatch(r"(add( automatically| to home screen)?|添加|自动添加|新增|自動新增)", attrs.get("text", ""), re.I)
                or rid.endswith(":id/add_to_workspace")
            ):
                continue
        elif rid != f"fun.upup.musicfree:id/widget_{name}":
            continue
        if expected and attrs.get("text") != expected:
            continue
        box = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", attrs.get("bounds", ""))
        if box:
            x, y, right, bottom = map(int, box.groups())
            if right > x and bottom > y:
                return x, y, right, bottom
    raise ValueError(f"missing {name} {expected!r} on {launcher}")


def check_cover(box, png):
    x, y, right, bottom = box
    crop = f"crop={right-x}:{bottom-y}:{x}:{y},format=rgb24"
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-xerror", "-i", str(png),
                                    "-vf", crop, "-frames:v", "1", "-f", "rawvideo", "-"])
    pixels = list(zip(data[::3], data[1::3], data[2::3]))
    matches = sum(max(abs(a-b) for a, b in zip(rgb, (36, 180, 105))) <= 10 for rgb in pixels)
    if len(pixels) != (right-x)*(bottom-y) or matches <= len(pixels)*0.6:
        raise ValueError(f"B cover missing from widget: {matches}/{len(pixels)} green pixels")


if __name__ == "__main__":
    xml, launcher, name, expected, *image = sys.argv[1:]
    box = bounds(xml, launcher, name, expected)
    if image:
        check_cover(box, Path(image[0]))
    print((box[0]+box[2])//2, (box[1]+box[3])//2)
