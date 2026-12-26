"""Select a loopback target for the optional browser tests."""
import argparse
import re


def selected_origin():
    cli = argparse.ArgumentParser()
    cli.add_argument("target", nargs="?", default="8794", help="Port or http://127.0.0.1:PORT")
    match = re.fullmatch(r"(?:http://127\.0\.0\.1:)?([0-9]{1,5})/?", cli.parse_args().target)
    if not match or not 1 <= int(match[1]) <= 65535:
        cli.error("请提供有效本机端口号或 http://127.0.0.1:端口号")
    return "http://127.0.0.1" + (f":{int(match[1])}" if int(match[1]) != 80 else "")
