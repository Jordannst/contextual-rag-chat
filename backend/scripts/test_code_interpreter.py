"""Jalankan dari folder ini: python -m unittest"""
import unittest

import matplotlib.pyplot as plt
import seaborn as sns
from matplotlib.colors import to_hex

from code_interpreter import LIGHT, fit_to_page

MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August']


class FitToPage(unittest.TestCase):
    def tearDown(self):
        plt.close('all')

    def test_theme_calls_keep_the_light_text(self):
        sns.set_theme(style='whitegrid')
        sns.set_style('white')
        plt.style.use('default')
        self.assertEqual(plt.rcParams['text.color'], LIGHT)

    def test_dark_text_is_lightened_only_on_the_background(self):
        plt.bar(['a', 'b'], [1, 2])
        above = plt.text(0, 1.5, 'above', color='black')
        inside = plt.text(1, 1, 'inside', color='black', ha='center')
        line = plt.axhline(1.2, color='black')
        fit_to_page(plt.gcf())
        self.assertEqual(above.get_color(), LIGHT)
        self.assertEqual(inside.get_color(), 'black')
        self.assertEqual(line.get_color(), LIGHT)
        self.assertEqual({grid.get_color() for grid in plt.gca().get_ygridlines()}, {plt.rcParams['grid.color']})

    def test_heatmap_numbers_stay_as_they_are(self):
        ax = sns.heatmap([[0, 1], [1, 0]], annot=True)
        before = [to_hex(text.get_color()) for text in ax.texts]
        fit_to_page(plt.gcf())
        self.assertEqual([to_hex(text.get_color()) for text in ax.texts], before)

    def test_labels_turn_only_when_they_collide(self):
        for months, rotation in ((MONTHS, 35), (MONTHS[:4], 0)):
            plt.figure()
            plt.bar(months, range(len(months)))
            fit_to_page(plt.gcf())
            self.assertEqual({label.get_rotation() for label in plt.gca().get_xticklabels()}, {rotation})


if __name__ == '__main__':
    unittest.main()
