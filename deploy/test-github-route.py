import importlib.util
import ipaddress
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("route", Path(__file__).with_name("refresh-github-route.py"))
route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(route)


class RouteTests(unittest.TestCase):
    def setUp(self):
        self.networks = [ipaddress.ip_network("140.82.112.0/20"), ipaddress.ip_network("10.0.0.0/8")]

    def test_only_public_ipv4_within_official_web_range(self):
        for address in ["127.0.0.1", "10.1.2.3", "::1", "1.1.1.1", "invalid"]:
            self.assertFalse(route.public_address(address, self.networks))
        self.assertTrue(route.public_address("140.82.112.3", self.networks))

    def test_untrusted_candidates_never_get_probed(self):
        probed = []
        result = route.choose_address("140.82.112.3", self.networks,
            ["127.0.0.1", "1.1.1.1", "140.82.112.4"], lambda ip: probed.append(ip) or ip.endswith(".4"))
        self.assertEqual(result, "140.82.112.4")
        self.assertEqual(probed, ["140.82.112.3", "140.82.112.4"])

    def test_no_healthy_route_does_not_choose_an_unreachable_address(self):
        with self.assertRaises(RuntimeError):
            route.choose_address("140.82.112.3", self.networks, ["140.82.112.4"], lambda _: False)

    def test_only_the_existing_route_is_updated_in_private_config(self):
        original = "OAuth__ClientSecret=untouched\r\nIM_GITHUB_IPV4=140.82.112.3\r\n"
        self.assertEqual(route.replace_config(original, "140.82.112.4"),
            "OAuth__ClientSecret=untouched\r\nIM_GITHUB_IPV4=140.82.112.4\r\n")
        with self.assertRaises(ValueError):
            route.replace_config("IM_GITHUB_IPV4=x\nIM_GITHUB_IPV4=y", "140.82.112.4")

    def test_other_hosts_and_shared_entries_are_preserved(self):
        original = "127.0.0.1 localhost\n140.82.112.3 github.com\n10.0.0.1 api\n"
        self.assertEqual(route.replace_hosts(original, "140.82.112.4"), original.replace(".112.3", ".112.4"))
        with self.assertRaises(ValueError):
            route.replace_hosts("140.82.112.3 github.com unrelated\n", "140.82.112.4")
        with self.assertRaises(ValueError):
            route.replace_hosts("127.0.0.1 localhost\n", "140.82.112.4")


if __name__ == "__main__":
    unittest.main()
